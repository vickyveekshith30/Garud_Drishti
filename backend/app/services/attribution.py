import math
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import List, Tuple
from sqlalchemy.orm import Session
from app.core.websocket import ws_manager
from app.db.models import (
    ResolutionStatus,
    ScanLedger,
    Shipment,
    ShipmentStage,
    ShipmentStatus,
    StageStatus,
    User,
    VerdictAndPenalty,
    VerdictType,
)
from app.services.ledger import get_ordered_blocks, verify_shipment_chain
from app.services.llm_explainer import generate_verdict_explanation
from app.services.pdf_generator import generate_verdict_pdf
from app.services.weather import fetch_weather_evidence


def _as_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def resolve_custodian_id(db: Session, shipment: Shipment, stage: ShipmentStage) -> uuid.UUID:
    """
    Scan-avoidance & custody resolver:
    Custody during `stage` (until `stage` completes two-party handover) belongs to `stage.giver_id`
    (verified against the last confirmed predecessor block's receiver_id in scan_ledger when present).
    """
    prior_stages = {
        s.id: s
        for s in db.query(ShipmentStage)
        .filter(
            ShipmentStage.shipment_id == shipment.id,
            ShipmentStage.stage_order < stage.stage_order,
        )
        .all()
    }
    ordered_blocks = get_ordered_blocks(db, shipment.id)
    for blk in reversed(ordered_blocks):
        if blk.stage_id in prior_stages:
            return prior_stages[blk.stage_id].receiver_id

    return stage.giver_id


def compute_penalty_inr(shipment: Shipment, verdict_type: VerdictType, delay_minutes: int) -> Decimal:
    if delay_minutes <= 0 or verdict_type == VerdictType.UNVERIFIED:
        return Decimal("0.00")
    if verdict_type == VerdictType.WEATHER_FORCE_MAJEURE and shipment.weather_penalty_waived:
        return Decimal("0.00")

    billed_hours = Decimal(str(max(1, math.ceil(delay_minutes / 60.0))))
    rate = Decimal(str(shipment.penalty_rate_per_hr))
    return (billed_hours * rate).quantize(Decimal("0.01"))


async def evaluate_stage_delay(
    db: Session,
    shipment: Shipment,
    stage: ShipmentStage,
    reference_time: datetime | None = None,
    gps_lat: float | None = None,
    gps_lng: float | None = None,
) -> Tuple[VerdictAndPenalty | None, bool]:
    """
    Evaluates whether a stage is delayed relative to expected_deadline.
    Returns (VerdictAndPenalty, created_new_bool).
    """
    now_utc = _as_utc(reference_time or datetime.now(timezone.utc))
    deadline_utc = _as_utc(stage.expected_deadline)

    is_finalized = stage.giver_confirmed_at is not None and stage.receiver_confirmed_at is not None
    effective_end: datetime | None = None
    if is_finalized:
        effective_end = max(_as_utc(stage.giver_confirmed_at), _as_utc(stage.receiver_confirmed_at))
    elif now_utc > deadline_utc:
        effective_end = now_utc

    if effective_end is None or effective_end <= deadline_utc:
        return None, False

    delay_minutes = max(1, int((effective_end - deadline_utc).total_seconds() // 60))
    if is_finalized:
        stage.status = StageStatus.LATE
    elif stage.giver_confirmed_at is None and stage.receiver_confirmed_at is None:
        stage.status = StageStatus.MISSED
    else:
        stage.status = StageStatus.LATE

    existing = (
        db.query(VerdictAndPenalty)
        .filter(VerdictAndPenalty.shipment_id == shipment.id, VerdictAndPenalty.stage_id == stage.id)
        .first()
    )

    if existing and existing.resolution_status in (ResolutionStatus.SETTLED, ResolutionStatus.DISPUTED):
        return existing, False

    custodian_id = resolve_custodian_id(db, shipment, stage)

    if existing and is_finalized and existing.delay_minutes == delay_minutes:
        return existing, False

    weather_evidence = await fetch_weather_evidence(
        stage=stage,
        incident_time=effective_end,
        gps_lat=gps_lat,
        gps_lng=gps_lng,
    )

    if not weather_evidence.get("telemetry_available", False):
        verdict_type = VerdictType.UNVERIFIED
    else:
        wind_breach = float(weather_evidence.get("wind_speed_kmh", 0.0)) > float(shipment.wind_threshold_kmh)
        wave_breach = stage.is_sea_leg and (
            float(weather_evidence.get("wave_height_m", 0.0)) > float(shipment.wave_threshold_m)
        )
        verdict_type = (
            VerdictType.WEATHER_FORCE_MAJEURE if (wind_breach or wave_breach) else VerdictType.NEGLIGENCE
        )

    penalty_amount = compute_penalty_inr(shipment, verdict_type, delay_minutes)

    if (
        existing
        and existing.verdict_type == verdict_type
        and Decimal(str(existing.penalty_amount)) == penalty_amount
        and abs(existing.delay_minutes - delay_minutes) < 15
    ):
        return existing, False

    explanation = await generate_verdict_explanation(
        shipment=shipment,
        stage=stage,
        delay_minutes=delay_minutes,
        verdict_type=verdict_type,
        penalty_amount=penalty_amount,
        weather_evidence=weather_evidence,
    )

    ledger_blocks = get_ordered_blocks(db, shipment.id)
    chain_valid, _, _, _, _ = verify_shipment_chain(db, shipment)
    custodian = db.query(User).filter(User.id == custodian_id).first()

    if existing:
        existing.custodian_id = custodian_id
        existing.delay_minutes = delay_minutes
        existing.weather_evidence_json = weather_evidence
        existing.verdict_type = verdict_type
        existing.penalty_amount = penalty_amount
        existing.llm_explanation = explanation
        existing.pdf_report_url = generate_verdict_pdf(existing, shipment, stage, custodian, ledger_blocks, chain_valid)
        db.flush()
        verdict_obj = existing
        created_new = False
    else:
        verdict_obj = VerdictAndPenalty(
            shipment_id=shipment.id,
            stage_id=stage.id,
            custodian_id=custodian_id,
            delay_minutes=delay_minutes,
            weather_evidence_json=weather_evidence,
            verdict_type=verdict_type,
            penalty_amount=penalty_amount,
            llm_explanation=explanation,
            pdf_report_url="/api/v1/verdicts/pending/pdf",
            resolution_status=ResolutionStatus.PENDING,
        )
        db.add(verdict_obj)
        db.flush()
        verdict_obj.pdf_report_url = generate_verdict_pdf(verdict_obj, shipment, stage, custodian, ledger_blocks, chain_valid)
        db.flush()
        created_new = True

    if shipment.status != ShipmentStatus.COMPLETED:
        shipment.status = ShipmentStatus.DELAYED

    all_stages = db.query(ShipmentStage).filter(ShipmentStage.shipment_id == shipment.id).all()
    recipient_ids = [
        str(shipment.exporter_id),
        str(stage.giver_id),
        str(stage.receiver_id),
        str(custodian_id),
    ]
    if shipment.importer_id:
        recipient_ids.append(str(shipment.importer_id))
    for st in all_stages:
        recipient_ids.extend([str(st.giver_id), str(st.receiver_id)])

    await ws_manager.broadcast_to_users(
        recipient_ids,
        {
            "event": "DELAY_VERDICT_ISSUED",
            "shipment_id": str(shipment.id),
            "shipment_code": shipment.shipment_code,
            "stage_id": str(stage.id),
            "stage_name": stage.stage_name,
            "verdict_id": str(verdict_obj.id),
            "verdict_type": verdict_obj.verdict_type.value,
            "delay_minutes": delay_minutes,
            "penalty_amount": float(verdict_obj.penalty_amount),
            "custodian_id": str(custodian_id),
            "explanation": verdict_obj.llm_explanation,
        },
    )

    return verdict_obj, created_new


async def check_shipment_delays(db: Session, shipment: Shipment) -> Tuple[int, int, List[VerdictAndPenalty]]:
    stages = (
        db.query(ShipmentStage)
        .filter(ShipmentStage.shipment_id == shipment.id)
        .order_by(ShipmentStage.stage_order.asc())
        .all()
    )
    created_count = 0
    updated_count = 0
    touched: List[VerdictAndPenalty] = []

    for stg in stages:
        verdict, is_new = await evaluate_stage_delay(db=db, shipment=shipment, stage=stg)
        if verdict is not None:
            touched.append(verdict)
            if is_new:
                created_count += 1
            else:
                updated_count += 1

    db.commit()
    return created_count, updated_count, touched
