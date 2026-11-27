import uuid
from datetime import datetime, timezone
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_
from sqlalchemy.orm import Session
from app.api.deps import get_current_user, require_roles
from app.db.database import get_db
from app.db.models import (
    Dispute,
    ScanLedger,
    Shipment,
    ShipmentStage,
    ShipmentStatus,
    StageStatus,
    User,
    UserRole,
    VerdictAndPenalty,
)
from app.schemas.shipment import (
    ChainVerificationResponse,
    LedgerBlockResponse,
    ShipmentCreateRequest,
    ShipmentDetailResponse,
    ShipmentSummaryResponse,
    StageResponse,
)
from app.services.attribution import check_shipment_delays
from app.services.ledger import get_ordered_blocks, verify_shipment_chain
from app.services.qr_signer import generate_signed_qr_token

router = APIRouter(prefix="/shipments", tags=["Shipments & Signed QR"])


def _user_can_access_shipment(db: Session, user: User, shipment: Shipment) -> bool:
    if shipment.exporter_id == user.id or shipment.importer_id == user.id:
        return True
    stage_match = (
        db.query(ShipmentStage.id)
        .filter(
            ShipmentStage.shipment_id == shipment.id,
            or_(ShipmentStage.giver_id == user.id, ShipmentStage.receiver_id == user.id),
        )
        .first()
    )
    return stage_match is not None


def _build_summary(db: Session, s: Shipment, user_map: dict[uuid.UUID, User]) -> ShipmentSummaryResponse:
    stages_count = db.query(ShipmentStage.id).filter(ShipmentStage.shipment_id == s.id).count()
    verdicts_count = db.query(VerdictAndPenalty.id).filter(VerdictAndPenalty.shipment_id == s.id).count()
    exporter = user_map.get(s.exporter_id)
    importer = user_map.get(s.importer_id) if s.importer_id else None
    return ShipmentSummaryResponse(
        id=s.id,
        shipment_code=s.shipment_code,
        cargo_description=s.cargo_description,
        origin_name=s.origin_name,
        destination_name=s.destination_name,
        exporter_id=s.exporter_id,
        exporter_name=exporter.name if exporter else None,
        importer_id=s.importer_id,
        importer_name=importer.name if importer else None,
        qr_token=s.qr_token,
        status=s.status,
        wind_threshold_kmh=s.wind_threshold_kmh,
        wave_threshold_m=s.wave_threshold_m,
        penalty_rate_per_hr=s.penalty_rate_per_hr,
        weather_penalty_waived=s.weather_penalty_waived,
        created_at=s.created_at,
        stages_count=stages_count,
        active_verdicts_count=verdicts_count,
    )


@router.post("", response_model=ShipmentDetailResponse, status_code=status.HTTP_201_CREATED)
def create_shipment(
    payload: ShipmentCreateRequest,
    current_user: User = Depends(require_roles(UserRole.EXPORTER_IMPORTER)),
    db: Session = Depends(get_db),
):
    code = (payload.shipment_code or "").strip().upper()
    if not code:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d")
        code = f"GD-NMP-{stamp}-{uuid.uuid4().hex[:6].upper()}"

    existing_code = db.query(Shipment).filter(Shipment.shipment_code == code).first()
    if existing_code:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Shipment code {code} already exists.",
        )

    stage_orders = [s.stage_order for s in payload.stages]
    if len(stage_orders) != len(set(stage_orders)):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Duplicate stage_order values are not allowed.",
        )

    referenced_ids = {stg.giver_id for stg in payload.stages} | {stg.receiver_id for stg in payload.stages}
    if payload.importer_id:
        referenced_ids.add(payload.importer_id)

    all_users = db.query(User).all()
    user_map = {u.id: u for u in all_users}
    missing_ids = [str(uid) for uid in referenced_ids if uid not in user_map]
    if missing_ids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown stakeholder user ID(s): {', '.join(missing_ids)}",
        )

    for stg in payload.stages:
        if stg.giver_id == stg.receiver_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Stage #{stg.stage_order} cannot assign the same party as both Giver and Receiver.",
            )

    shipment_id = uuid.uuid4()
    signed_token = generate_signed_qr_token(
        shipment_id=shipment_id,
        shipment_code=code,
        exporter_id=current_user.id,
    )

    shipment = Shipment(
        id=shipment_id,
        shipment_code=code,
        cargo_description=payload.cargo_description.strip(),
        origin_name=payload.origin_name.strip(),
        destination_name=payload.destination_name.strip(),
        exporter_id=current_user.id,
        importer_id=payload.importer_id,
        qr_token=signed_token,
        status=ShipmentStatus.CREATED,
        wind_threshold_kmh=payload.wind_threshold_kmh,
        wave_threshold_m=payload.wave_threshold_m,
        penalty_rate_per_hr=payload.penalty_rate_per_hr,
        weather_penalty_waived=payload.weather_penalty_waived,
    )
    db.add(shipment)
    db.flush()

    sorted_stages = sorted(payload.stages, key=lambda item: item.stage_order)
    created_stages: List[ShipmentStage] = []
    for stg_in in sorted_stages:
        stg = ShipmentStage(
            shipment_id=shipment.id,
            stage_order=stg_in.stage_order,
            stage_name=stg_in.stage_name.strip(),
            is_sea_leg=stg_in.is_sea_leg,
            origin_lat=stg_in.origin_lat,
            origin_lng=stg_in.origin_lng,
            dest_lat=stg_in.dest_lat,
            dest_lng=stg_in.dest_lng,
            giver_id=stg_in.giver_id,
            receiver_id=stg_in.receiver_id,
            expected_deadline=stg_in.expected_deadline,
            status=StageStatus.PENDING,
        )
        db.add(stg)
        created_stages.append(stg)

    db.commit()
    db.refresh(shipment)

    stage_responses = [
        StageResponse(
            id=st.id,
            shipment_id=st.shipment_id,
            stage_order=st.stage_order,
            stage_name=st.stage_name,
            is_sea_leg=st.is_sea_leg,
            origin_lat=st.origin_lat,
            origin_lng=st.origin_lng,
            dest_lat=st.dest_lat,
            dest_lng=st.dest_lng,
            giver_id=st.giver_id,
            giver_name=user_map[st.giver_id].name if st.giver_id in user_map else None,
            receiver_id=st.receiver_id,
            receiver_name=user_map[st.receiver_id].name if st.receiver_id in user_map else None,
            expected_deadline=st.expected_deadline,
            giver_confirmed_at=st.giver_confirmed_at,
            receiver_confirmed_at=st.receiver_confirmed_at,
            giver_gps_lat=st.giver_gps_lat,
            giver_gps_lng=st.giver_gps_lng,
            status=st.status,
        )
        for st in created_stages
    ]

    summary = _build_summary(db, shipment, user_map)
    return ShipmentDetailResponse(
        **summary.model_dump(),
        stages=stage_responses,
        ledger=[],
        verdicts=[],
    )


@router.get("", response_model=List[ShipmentSummaryResponse])
def list_shipments(
    direction: Optional[str] = Query(default=None, description="dispatched or incoming for EXPORTER_IMPORTER"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    all_users = db.query(User).all()
    user_map = {u.id: u for u in all_users}

    if current_user.role in (UserRole.PORT_AUTHORITY, UserRole.LOGISTICS):
        stage_shipment_ids = [
            row[0]
            for row in db.query(ShipmentStage.shipment_id)
            .filter(or_(ShipmentStage.giver_id == current_user.id, ShipmentStage.receiver_id == current_user.id))
            .distinct()
            .all()
        ]
        if not stage_shipment_ids:
            return []
        shipments = (
            db.query(Shipment)
            .filter(Shipment.id.in_(stage_shipment_ids))
            .order_by(Shipment.created_at.desc())
            .all()
        )
    else:
        # EXPORTER_IMPORTER
        if direction == "dispatched":
            shipments = (
                db.query(Shipment)
                .filter(Shipment.exporter_id == current_user.id)
                .order_by(Shipment.created_at.desc())
                .all()
            )
        elif direction == "incoming":
            shipments = (
                db.query(Shipment)
                .filter(Shipment.importer_id == current_user.id)
                .order_by(Shipment.created_at.desc())
                .all()
            )
        else:
            shipments = (
                db.query(Shipment)
                .filter(or_(Shipment.exporter_id == current_user.id, Shipment.importer_id == current_user.id))
                .order_by(Shipment.created_at.desc())
                .all()
            )

    return [_build_summary(db, s, user_map) for s in shipments]


@router.get("/{shipment_id}", response_model=ShipmentDetailResponse)
def get_shipment_detail(
    shipment_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    shipment = db.query(Shipment).filter(Shipment.id == shipment_id).first()
    if not shipment:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shipment not found.")

    if not _user_can_access_shipment(db, current_user, shipment):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to view this shipment.")

    all_users = db.query(User).all()
    user_map = {u.id: u for u in all_users}

    stages = (
        db.query(ShipmentStage)
        .filter(ShipmentStage.shipment_id == shipment.id)
        .order_by(ShipmentStage.stage_order.asc())
        .all()
    )
    ledger_blocks = get_ordered_blocks(db, shipment.id)
    verdicts = (
        db.query(VerdictAndPenalty)
        .filter(VerdictAndPenalty.shipment_id == shipment.id)
        .order_by(VerdictAndPenalty.created_at.desc())
        .all()
    )

    stage_responses = [
        StageResponse(
            id=st.id,
            shipment_id=st.shipment_id,
            stage_order=st.stage_order,
            stage_name=st.stage_name,
            is_sea_leg=st.is_sea_leg,
            origin_lat=st.origin_lat,
            origin_lng=st.origin_lng,
            dest_lat=st.dest_lat,
            dest_lng=st.dest_lng,
            giver_id=st.giver_id,
            giver_name=user_map[st.giver_id].name if st.giver_id in user_map else None,
            receiver_id=st.receiver_id,
            receiver_name=user_map[st.receiver_id].name if st.receiver_id in user_map else None,
            expected_deadline=st.expected_deadline,
            giver_confirmed_at=st.giver_confirmed_at,
            receiver_confirmed_at=st.receiver_confirmed_at,
            giver_gps_lat=st.giver_gps_lat,
            giver_gps_lng=st.giver_gps_lng,
            status=st.status,
        )
        for st in stages
    ]

    verdict_dicts = []
    for v in verdicts:
        disputes = (
            db.query(Dispute)
            .filter(Dispute.verdict_id == v.id)
            .order_by(Dispute.created_at.desc())
            .all()
        )
        verdict_dicts.append(
            {
                "id": str(v.id),
                "shipment_id": str(v.shipment_id),
                "stage_id": str(v.stage_id),
                "custodian_id": str(v.custodian_id),
                "custodian_name": user_map[v.custodian_id].name if v.custodian_id in user_map else str(v.custodian_id),
                "delay_minutes": v.delay_minutes,
                "weather_evidence_json": v.weather_evidence_json,
                "verdict_type": v.verdict_type.value,
                "penalty_amount": float(v.penalty_amount),
                "llm_explanation": v.llm_explanation,
                "pdf_report_url": v.pdf_report_url,
                "resolution_status": v.resolution_status.value,
                "created_at": v.created_at.isoformat(),
                "disputes": [
                    {
                        "id": str(d.id),
                        "verdict_id": str(d.verdict_id),
                        "raised_by_id": str(d.raised_by_id),
                        "raised_by_name": user_map[d.raised_by_id].name if d.raised_by_id in user_map else None,
                        "reason": d.reason,
                        "evidence_file_url": d.evidence_file_url,
                        "created_at": d.created_at.isoformat(),
                    }
                    for d in disputes
                ],
            }
        )

    summary = _build_summary(db, shipment, user_map)
    return ShipmentDetailResponse(
        **summary.model_dump(),
        stages=stage_responses,
        ledger=[LedgerBlockResponse.model_validate(b) for b in ledger_blocks],
        verdicts=verdict_dicts,
    )


@router.get("/{shipment_id}/verify-chain", response_model=ChainVerificationResponse)
def verify_chain(
    shipment_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    shipment = db.query(Shipment).filter(Shipment.id == shipment_id).first()
    if not shipment:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shipment not found.")
    if not _user_can_access_shipment(db, current_user, shipment):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized.")

    is_valid, total, verified, broken_at, msg = verify_shipment_chain(db, shipment)
    return ChainVerificationResponse(
        shipment_id=shipment.id,
        shipment_code=shipment.shipment_code,
        is_valid=is_valid,
        total_blocks=total,
        verified_blocks=verified,
        broken_at_block=broken_at,
        message=msg,
    )


@router.post("/{shipment_id}/check-delays")
async def trigger_delay_check(
    shipment_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    shipment = db.query(Shipment).filter(Shipment.id == shipment_id).first()
    if not shipment:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shipment not found.")
    if not _user_can_access_shipment(db, current_user, shipment):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized.")

    created, updated, verdicts = await check_shipment_delays(db, shipment)
    return {
        "shipment_id": str(shipment.id),
        "newly_created_verdicts": created,
        "updated_verdicts": updated,
        "verdicts_count": len(verdicts),
    }
