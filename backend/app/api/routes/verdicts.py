import os
import uuid
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import or_
from sqlalchemy.orm import Session
from app.api.deps import get_current_user
from app.core.config import settings
from app.core.websocket import ws_manager
from app.db.database import get_db
from app.db.models import (
    Dispute,
    ResolutionStatus,
    Shipment,
    ShipmentStage,
    User,
    VerdictAndPenalty,
)
from app.schemas.verdict import DisputeResponse, VerdictResponse
from app.services.ledger import get_ordered_blocks, verify_shipment_chain
from app.services.pdf_generator import generate_verdict_pdf

router = APIRouter(prefix="/verdicts", tags=["Verdicts, PDF Audits & Disputes"])

MAX_EVIDENCE_BYTES = 10 * 1024 * 1024  # 10 MB


def _assert_verdict_access(db: Session, user: User, verdict: VerdictAndPenalty) -> Shipment:
    shipment = db.query(Shipment).filter(Shipment.id == verdict.shipment_id).first()
    if not shipment:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Parent shipment not found.")

    if shipment.exporter_id == user.id or shipment.importer_id == user.id or verdict.custodian_id == user.id:
        return shipment

    stage_match = (
        db.query(ShipmentStage.id)
        .filter(
            ShipmentStage.shipment_id == shipment.id,
            or_(ShipmentStage.giver_id == user.id, ShipmentStage.receiver_id == user.id),
        )
        .first()
    )
    if not stage_match:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to access this verdict.")
    return shipment


def _regenerate_pdf(db: Session, verdict: VerdictAndPenalty, shipment: Shipment) -> None:
    stage = db.query(ShipmentStage).filter(ShipmentStage.id == verdict.stage_id).first()
    if not stage:
        return
    custodian = db.query(User).filter(User.id == verdict.custodian_id).first()
    ledger_blocks = get_ordered_blocks(db, shipment.id)
    chain_valid, _, _, _, _ = verify_shipment_chain(db, shipment)
    generate_verdict_pdf(verdict, shipment, stage, custodian, ledger_blocks, chain_valid)


def _to_verdict_response(db: Session, v: VerdictAndPenalty, user_map: dict[uuid.UUID, User]) -> VerdictResponse:
    shipment = db.query(Shipment).filter(Shipment.id == v.shipment_id).first()
    stage = db.query(ShipmentStage).filter(ShipmentStage.id == v.stage_id).first()
    disputes = db.query(Dispute).filter(Dispute.verdict_id == v.id).order_by(Dispute.created_at.desc()).all()

    dispute_items = [
        DisputeResponse(
            id=d.id,
            verdict_id=d.verdict_id,
            raised_by_id=d.raised_by_id,
            raised_by_name=user_map[d.raised_by_id].name if d.raised_by_id in user_map else None,
            reason=d.reason,
            evidence_file_url=d.evidence_file_url,
            created_at=d.created_at,
        )
        for d in disputes
    ]

    custodian = user_map.get(v.custodian_id)
    return VerdictResponse(
        id=v.id,
        shipment_id=v.shipment_id,
        shipment_code=shipment.shipment_code if shipment else None,
        stage_id=v.stage_id,
        stage_name=stage.stage_name if stage else None,
        custodian_id=v.custodian_id,
        custodian_name=custodian.name if custodian else None,
        delay_minutes=v.delay_minutes,
        weather_evidence_json=v.weather_evidence_json or {},
        verdict_type=v.verdict_type,
        penalty_amount=v.penalty_amount,
        llm_explanation=v.llm_explanation,
        pdf_report_url=v.pdf_report_url,
        resolution_status=v.resolution_status,
        created_at=v.created_at,
        disputes=dispute_items,
    )


@router.get("/{verdict_id}", response_model=VerdictResponse)
def get_verdict(
    verdict_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    verdict = db.query(VerdictAndPenalty).filter(VerdictAndPenalty.id == verdict_id).first()
    if not verdict:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Verdict not found.")
    _assert_verdict_access(db, current_user, verdict)
    user_map = {u.id: u for u in db.query(User).all()}
    return _to_verdict_response(db, verdict, user_map)


@router.get("/{verdict_id}/pdf")
def download_verdict_pdf(
    verdict_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    verdict = db.query(VerdictAndPenalty).filter(VerdictAndPenalty.id == verdict_id).first()
    if not verdict:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Verdict not found.")

    shipment = _assert_verdict_access(db, current_user, verdict)
    stage = db.query(ShipmentStage).filter(ShipmentStage.id == verdict.stage_id).first()
    if not stage:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shipment stage missing.")

    pdf_dir = os.path.join(settings.UPLOAD_DIR, "reports")
    file_path = os.path.join(pdf_dir, f"verdict_{verdict.id}.pdf")

    if not os.path.exists(file_path):
        _regenerate_pdf(db, verdict, shipment)

    return FileResponse(
        path=file_path,
        media_type="application/pdf",
        filename=f"Garud_Drishti_Audit_{shipment.shipment_code}_{str(verdict.id)[:8]}.pdf",
    )


@router.get("/{verdict_id}/disputes/{dispute_id}/evidence")
def download_dispute_evidence(
    verdict_id: uuid.UUID,
    dispute_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    verdict = db.query(VerdictAndPenalty).filter(VerdictAndPenalty.id == verdict_id).first()
    if not verdict:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Verdict not found.")
    _assert_verdict_access(db, current_user, verdict)

    dispute = db.query(Dispute).filter(Dispute.id == dispute_id, Dispute.verdict_id == verdict.id).first()
    if not dispute or not dispute.evidence_file_url:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dispute evidence file not found.")

    filename = os.path.basename(dispute.evidence_file_url)
    file_path = os.path.join(settings.UPLOAD_DIR, "disputes", filename)
    if not os.path.exists(file_path):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Evidence file missing from storage.")

    return FileResponse(path=file_path, filename=filename)


@router.post("/{verdict_id}/accept", response_model=VerdictResponse)
async def accept_verdict(
    verdict_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    verdict = db.query(VerdictAndPenalty).filter(VerdictAndPenalty.id == verdict_id).first()
    if not verdict:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Verdict not found.")

    shipment = _assert_verdict_access(db, current_user, verdict)
    if verdict.resolution_status == ResolutionStatus.SETTLED:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Verdict is already settled.")

    verdict.resolution_status = ResolutionStatus.SETTLED
    db.commit()
    db.refresh(verdict)
    _regenerate_pdf(db, verdict, shipment)

    all_stages = db.query(ShipmentStage).filter(ShipmentStage.shipment_id == shipment.id).all()
    recipients = [str(shipment.exporter_id), str(verdict.custodian_id)]
    if shipment.importer_id:
        recipients.append(str(shipment.importer_id))
    for st in all_stages:
        recipients.extend([str(st.giver_id), str(st.receiver_id)])

    await ws_manager.broadcast_to_users(
        recipients,
        {
            "event": "VERDICT_SETTLED",
            "verdict_id": str(verdict.id),
            "shipment_id": str(shipment.id),
            "resolution_status": verdict.resolution_status.value,
        },
    )

    user_map = {u.id: u for u in db.query(User).all()}
    return _to_verdict_response(db, verdict, user_map)


@router.post("/{verdict_id}/dispute", response_model=VerdictResponse)
async def dispute_verdict(
    verdict_id: uuid.UUID,
    reason: str = Form(...),
    evidence_file: UploadFile | None = File(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    verdict = db.query(VerdictAndPenalty).filter(VerdictAndPenalty.id == verdict_id).first()
    if not verdict:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Verdict not found.")

    shipment = _assert_verdict_access(db, current_user, verdict)
    if verdict.resolution_status == ResolutionStatus.SETTLED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot dispute a verdict that has already been settled.",
        )

    cleaned_reason = reason.strip()
    if not cleaned_reason:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Dispute reason cannot be empty.")

    evidence_url: str | None = None
    if evidence_file and evidence_file.filename:
        content = await evidence_file.read(MAX_EVIDENCE_BYTES + 1)
        if len(content) > MAX_EVIDENCE_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail="Counter-evidence file exceeds 10 MB limit.",
            )
        ev_dir = os.path.join(settings.UPLOAD_DIR, "disputes")
        os.makedirs(ev_dir, exist_ok=True)
        safe_name = os.path.basename(evidence_file.filename).replace(" ", "_")
        stored_name = f"{uuid.uuid4().hex}_{safe_name}"
        stored_path = os.path.join(ev_dir, stored_name)
        with open(stored_path, "wb") as f:
            f.write(content)
        evidence_url = f"/uploads/disputes/{stored_name}"

    dispute = Dispute(
        verdict_id=verdict.id,
        raised_by_id=current_user.id,
        reason=cleaned_reason,
        evidence_file_url=evidence_url,
    )
    db.add(dispute)
    verdict.resolution_status = ResolutionStatus.DISPUTED
    db.commit()
    db.refresh(verdict)
    _regenerate_pdf(db, verdict, shipment)

    all_stages = db.query(ShipmentStage).filter(ShipmentStage.shipment_id == shipment.id).all()
    recipients = [str(shipment.exporter_id), str(verdict.custodian_id)]
    if shipment.importer_id:
        recipients.append(str(shipment.importer_id))
    for st in all_stages:
        recipients.extend([str(st.giver_id), str(st.receiver_id)])

    await ws_manager.broadcast_to_users(
        recipients,
        {
            "event": "VERDICT_DISPUTED",
            "verdict_id": str(verdict.id),
            "shipment_id": str(shipment.id),
            "raised_by_id": str(current_user.id),
            "reason": cleaned_reason,
        },
    )

    user_map = {u.id: u for u in db.query(User).all()}
    return _to_verdict_response(db, verdict, user_map)
