import uuid
from datetime import datetime, timedelta, timezone
from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.api.deps import get_current_user
from app.core.websocket import ws_manager
from app.db.database import get_db
from app.db.models import (
    ScanLedger,
    Shipment,
    ShipmentStage,
    ShipmentStatus,
    StageStatus,
    User,
)
from app.schemas.scan import (
    OfflineSyncItemResult,
    OfflineSyncRequest,
    OfflineSyncResponse,
    ScanConfirmRequest,
    ScanConfirmResponse,
)
from app.services.attribution import evaluate_stage_delay
from app.services.ledger import append_ledger_entry
from app.services.qr_signer import verify_signed_qr_token

router = APIRouter(prefix="/scans", tags=["Two-Party Handshakes & Offline Sync"])

MAX_FUTURE_CLOCK_SKEW = timedelta(minutes=2)
MAX_OFFLINE_BACKDATE_WINDOW = timedelta(days=7)


def _normalize_utc(dt: datetime | None) -> datetime:
    if dt is None:
        return datetime.now(timezone.utc)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _validate_scan_timestamp(
    scan_utc: datetime,
    shipment: Shipment,
    stage: ShipmentStage,
    all_stages: List[ShipmentStage],
    synced_from_offline: bool,
) -> None:
    """Cross-check client scan timestamps against server UTC time and causal stage ordering."""
    server_now = datetime.now(timezone.utc)
    if scan_utc > server_now + MAX_FUTURE_CLOCK_SKEW:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Scan timestamp rejected: client clock is ahead of server UTC time.",
        )

    created_utc = _normalize_utc(shipment.created_at)
    if scan_utc < created_utc - timedelta(seconds=10):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Scan timestamp rejected: timestamp predates shipment creation.",
        )

    if synced_from_offline and (server_now - scan_utc) > MAX_OFFLINE_BACKDATE_WINDOW:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Offline scan timestamp rejected: exceeds maximum 7-day offline sync window.",
        )

    for prev_st in all_stages:
        if prev_st.stage_order < stage.stage_order:
            prev_ts = prev_st.receiver_confirmed_at or prev_st.giver_confirmed_at
            if prev_ts is not None and scan_utc < _normalize_utc(prev_ts) - timedelta(seconds=5):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Scan timestamp rejected: predates completed handover of stage #{prev_st.stage_order}.",
                )


async def _process_single_scan(
    db: Session,
    user: User,
    qr_token: str,
    stage_id: uuid.UUID,
    gps_lat: float,
    gps_lng: float,
    scan_time: datetime,
    synced_from_offline: bool,
) -> ScanConfirmResponse:
    try:
        token_data = verify_signed_qr_token(qr_token)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    stage = db.query(ShipmentStage).filter(ShipmentStage.id == stage_id).first()
    if not stage:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shipment stage not found.")

    shipment = db.query(Shipment).filter(Shipment.id == stage.shipment_id).first()
    if not shipment:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Parent shipment not found.")

    if str(shipment.id) != str(token_data.get("shipment_id")) or shipment.qr_token != qr_token.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="QR token does not match this shipment or was revoked/altered.",
        )

    is_giver = user.id == stage.giver_id
    is_receiver = user.id == stage.receiver_id
    if not is_giver and not is_receiver:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Caller is neither the assigned Giver nor the assigned Receiver for this stage.",
        )

    existing_ledger = (
        db.query(ScanLedger)
        .filter(ScanLedger.shipment_id == shipment.id, ScanLedger.stage_id == stage.id)
        .first()
    )
    if existing_ledger or (stage.giver_confirmed_at is not None and stage.receiver_confirmed_at is not None):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Stage handover is already two-party confirmed and committed to the ledger.",
        )

    all_stages = (
        db.query(ShipmentStage)
        .filter(ShipmentStage.shipment_id == shipment.id)
        .order_by(ShipmentStage.stage_order.asc())
        .all()
    )

    for prev_st in all_stages:
        if prev_st.stage_order < stage.stage_order:
            if prev_st.giver_confirmed_at is None or prev_st.receiver_confirmed_at is None:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Previous stage #{prev_st.stage_order} must complete two-party handover before this stage.",
                )

    scan_utc = _normalize_utc(scan_time)
    _validate_scan_timestamp(
        scan_utc=scan_utc,
        shipment=shipment,
        stage=stage,
        all_stages=all_stages,
        synced_from_offline=synced_from_offline,
    )

    role_recorded = "GIVER" if is_giver else "RECEIVER"

    if is_giver:
        if stage.giver_confirmed_at is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Giver scan already recorded for this stage; awaiting Receiver confirmation.",
            )
        stage.giver_confirmed_at = scan_utc
        stage.giver_gps_lat = float(gps_lat)
        stage.giver_gps_lng = float(gps_lng)
        if stage.receiver_confirmed_at is None and stage.status in (StageStatus.PENDING, StageStatus.MISSED):
            stage.status = StageStatus.GIVER_SCANNED
    else:
        if stage.receiver_confirmed_at is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Receiver scan already recorded for this stage; awaiting Giver confirmation.",
            )
        stage.receiver_confirmed_at = scan_utc

    both_confirmed = stage.giver_confirmed_at is not None and stage.receiver_confirmed_at is not None
    ledger_hash: str | None = None
    verdict_triggered = False

    if both_confirmed:
        giver_dt = _normalize_utc(stage.giver_confirmed_at)
        receiver_dt = _normalize_utc(stage.receiver_confirmed_at)
        handover_completed_at = max(giver_dt, receiver_dt)
        deadline_utc = _normalize_utc(stage.expected_deadline)

        stage.status = StageStatus.LATE if handover_completed_at > deadline_utc else StageStatus.CONFIRMED

        ledger_entry = append_ledger_entry(
            db=db,
            shipment_id=shipment.id,
            stage_id=stage.id,
            giver_scanned_at=giver_dt,
            receiver_scanned_at=receiver_dt,
            gps_lat=gps_lat,
            gps_lng=gps_lng,
            synced_from_offline=synced_from_offline,
        )
        ledger_hash = ledger_entry.current_hash

        if all_stages and all(
            st.giver_confirmed_at is not None and st.receiver_confirmed_at is not None
            for st in all_stages
        ):
            shipment.status = ShipmentStatus.COMPLETED
        elif shipment.status == ShipmentStatus.CREATED:
            shipment.status = ShipmentStatus.IN_TRANSIT

        verdict_obj, _ = await evaluate_stage_delay(
            db=db,
            shipment=shipment,
            stage=stage,
            reference_time=handover_completed_at,
            gps_lat=gps_lat,
            gps_lng=gps_lng,
        )
        verdict_triggered = verdict_obj is not None
    else:
        if shipment.status == ShipmentStatus.CREATED:
            shipment.status = ShipmentStatus.IN_TRANSIT

    db.commit()
    db.refresh(stage)
    db.refresh(shipment)

    recipients = [str(shipment.exporter_id), str(stage.giver_id), str(stage.receiver_id)]
    if shipment.importer_id:
        recipients.append(str(shipment.importer_id))
    for st in all_stages:
        recipients.extend([str(st.giver_id), str(st.receiver_id)])

    await ws_manager.broadcast_to_users(
        recipients,
        {
            "event": "HANDSHAKE_UPDATED",
            "shipment_id": str(shipment.id),
            "shipment_code": shipment.shipment_code,
            "stage_id": str(stage.id),
            "role_recorded": role_recorded,
            "both_confirmed": both_confirmed,
            "ledger_hash": ledger_hash,
            "synced_from_offline": synced_from_offline,
        },
    )

    return ScanConfirmResponse(
        stage_id=stage.id,
        stage_status=stage.status.value,
        shipment_status=shipment.status.value,
        role_recorded=role_recorded,
        both_confirmed=both_confirmed,
        ledger_committed=both_confirmed,
        current_hash=ledger_hash,
        verdict_triggered=verdict_triggered,
        message=(
            "Two-party handover confirmed and committed to SHA-256 ledger."
            if both_confirmed
            else f"{role_recorded} scan recorded. Awaiting counterparty scan to finalize ledger block."
        ),
    )


@router.post("/confirm", response_model=ScanConfirmResponse)
async def confirm_scan(
    payload: ScanConfirmRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return await _process_single_scan(
        db=db,
        user=current_user,
        qr_token=payload.qr_token,
        stage_id=payload.stage_id,
        gps_lat=payload.gps_lat,
        gps_lng=payload.gps_lng,
        scan_time=payload.scanned_at or datetime.now(timezone.utc),
        synced_from_offline=payload.synced_from_offline,
    )


@router.post("/offline-sync", response_model=OfflineSyncResponse)
async def offline_sync(
    payload: OfflineSyncRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sorted_items = sorted(payload.scans, key=lambda x: _normalize_utc(x.scanned_at))
    results: List[OfflineSyncItemResult] = []
    succeeded = 0
    failed = 0

    for item in sorted_items:
        try:
            res = await _process_single_scan(
                db=db,
                user=current_user,
                qr_token=item.qr_token,
                stage_id=item.stage_id,
                gps_lat=item.gps_lat,
                gps_lng=item.gps_lng,
                scan_time=_normalize_utc(item.scanned_at),
                synced_from_offline=True,
            )
            succeeded += 1
            results.append(
                OfflineSyncItemResult(
                    client_queue_id=item.client_queue_id,
                    stage_id=item.stage_id,
                    success=True,
                    message=res.message,
                    current_hash=res.current_hash,
                )
            )
        except HTTPException as exc:
            db.rollback()
            failed += 1
            results.append(
                OfflineSyncItemResult(
                    client_queue_id=item.client_queue_id,
                    stage_id=item.stage_id,
                    success=False,
                    message=str(exc.detail),
                )
            )
        except Exception as exc:
            db.rollback()
            failed += 1
            results.append(
                OfflineSyncItemResult(
                    client_queue_id=item.client_queue_id,
                    stage_id=item.stage_id,
                    success=False,
                    message=f"Sync failed: {exc}",
                )
            )

    return OfflineSyncResponse(
        processed_count=len(sorted_items),
        succeeded_count=succeeded,
        failed_count=failed,
        results=results,
    )
