import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from sqlalchemy.orm import Session
from app.core.security import hash_password
from app.db.database import Base, SessionLocal, engine
from app.db.models import (
    ResolutionStatus,
    ScanLedger,
    Shipment,
    ShipmentStage,
    ShipmentStatus,
    StageStatus,
    User,
    UserRole,
    VerdictAndPenalty,
    VerdictType,
)
from app.services.ledger import append_ledger_entry, verify_shipment_chain
from app.services.llm_explainer import _deterministic_explanation
from app.services.pdf_generator import generate_verdict_pdf
from app.services.qr_signer import generate_signed_qr_token


def seed_database(db: Session) -> None:
    if db.query(User).count() > 0:
        return

    now = datetime.now(timezone.utc)
    default_pwd_hash = hash_password("Password@123")

    exporter = User(
        id=uuid.uuid4(),
        name="Mangalore Cashew & Spice Exports",
        email="exporter@garud.in",
        password_hash=default_pwd_hash,
        role=UserRole.EXPORTER_IMPORTER,
    )
    importer = User(
        id=uuid.uuid4(),
        name="Mumbai Coastal Foods Pvt Ltd",
        email="importer@garud.in",
        password_hash=default_pwd_hash,
        role=UserRole.EXPORTER_IMPORTER,
    )
    logistics = User(
        id=uuid.uuid4(),
        name="Konkan Express Cargo Movers",
        email="logistics@garud.in",
        password_hash=default_pwd_hash,
        role=UserRole.LOGISTICS,
    )
    port_auth = User(
        id=uuid.uuid4(),
        name="New Mangalore Port Authority",
        email="port@garud.in",
        password_hash=default_pwd_hash,
        role=UserRole.PORT_AUTHORITY,
    )
    db.add_all([exporter, importer, logistics, port_auth])
    db.flush()

    # 1. Active Shipment GD-NMP-2026-101 (Ready for live scanning)
    s1_id = uuid.uuid4()
    s1_code = "GD-NMP-2026-101"
    s1 = Shipment(
        id=s1_id,
        shipment_code=s1_code,
        cargo_description="420 Cartons Export-Grade W240 Cashews & Malabar Pepper (20ft Reefer)",
        origin_name="Mangalore Industrial Estate (Surathkal/Baikampady)",
        destination_name="JNPT / Mumbai Coastal Terminal",
        exporter_id=exporter.id,
        importer_id=importer.id,
        qr_token=generate_signed_qr_token(s1_id, s1_code, exporter.id),
        status=ShipmentStatus.IN_TRANSIT,
        wind_threshold_kmh=45.0,
        wave_threshold_m=2.5,
        penalty_rate_per_hr=Decimal("2500.00"),
        weather_penalty_waived=True,
    )
    db.add(s1)
    db.flush()

    st1_1 = ShipmentStage(
        id=uuid.uuid4(),
        shipment_id=s1.id,
        stage_order=1,
        stage_name="Factory Gate to Transporter",
        is_sea_leg=False,
        origin_lat=12.9141,
        origin_lng=74.8560,
        dest_lat=12.9279,
        dest_lng=74.8120,
        giver_id=exporter.id,
        receiver_id=logistics.id,
        expected_deadline=now + timedelta(hours=4),
        giver_confirmed_at=now - timedelta(minutes=25),
        receiver_confirmed_at=now - timedelta(minutes=20),
        status=StageStatus.CONFIRMED,
    )
    st1_2 = ShipmentStage(
        id=uuid.uuid4(),
        shipment_id=s1.id,
        stage_order=2,
        stage_name="Highway Transit to New Mangalore Port",
        is_sea_leg=False,
        origin_lat=12.9279,
        origin_lng=74.8120,
        dest_lat=12.9255,
        dest_lng=74.8058,
        giver_id=logistics.id,
        receiver_id=port_auth.id,
        expected_deadline=now + timedelta(hours=8),
        status=StageStatus.PENDING,
    )
    st1_3 = ShipmentStage(
        id=uuid.uuid4(),
        shipment_id=s1.id,
        stage_order=3,
        stage_name="Port Terminal & Vessel Loading",
        is_sea_leg=False,
        origin_lat=12.9255,
        origin_lng=74.8058,
        dest_lat=12.9180,
        dest_lng=74.7920,
        giver_id=port_auth.id,
        receiver_id=logistics.id,
        expected_deadline=now + timedelta(hours=16),
        status=StageStatus.PENDING,
    )
    st1_4 = ShipmentStage(
        id=uuid.uuid4(),
        shipment_id=s1.id,
        stage_order=4,
        stage_name="Coastal Sea Transit to Destination",
        is_sea_leg=True,
        origin_lat=12.9180,
        origin_lng=74.7920,
        dest_lat=18.9490,
        dest_lng=72.9510,
        giver_id=logistics.id,
        receiver_id=importer.id,
        expected_deadline=now + timedelta(hours=48),
        status=StageStatus.PENDING,
    )
    db.add_all([st1_1, st1_2, st1_3, st1_4])
    db.flush()

    append_ledger_entry(
        db=db,
        shipment_id=s1.id,
        stage_id=st1_1.id,
        giver_scanned_at=now - timedelta(minutes=25),
        receiver_scanned_at=now - timedelta(minutes=20),
        gps_lat=12.9279,
        gps_lng=74.8120,
        synced_from_offline=False,
    )

    # 2. Delayed Negligence Shipment GD-NMP-2026-102 (Pre-populated verdict + PDF)
    s2_id = uuid.uuid4()
    s2_code = "GD-NMP-2026-102"
    s2 = Shipment(
        id=s2_id,
        shipment_code=s2_code,
        cargo_description="310 Sacks Processed Areca & Coastal Spices (20ft Dry Container)",
        origin_name="Panambur / Baikampady Logistics Hub, Mangalore",
        destination_name="Kochi / Mumbai Coastal Depot",
        exporter_id=exporter.id,
        importer_id=importer.id,
        qr_token=generate_signed_qr_token(s2_id, s2_code, exporter.id),
        status=ShipmentStatus.DELAYED,
        wind_threshold_kmh=45.0,
        wave_threshold_m=2.5,
        penalty_rate_per_hr=Decimal("2500.00"),
        weather_penalty_waived=True,
    )
    db.add(s2)
    db.flush()

    st2_1 = ShipmentStage(
        id=uuid.uuid4(),
        shipment_id=s2.id,
        stage_order=1,
        stage_name="Factory Gate to Transporter",
        is_sea_leg=False,
        origin_lat=12.9400,
        origin_lng=74.8250,
        dest_lat=12.9310,
        dest_lng=74.8100,
        giver_id=exporter.id,
        receiver_id=logistics.id,
        expected_deadline=now - timedelta(hours=8),
        giver_confirmed_at=now - timedelta(hours=9),
        receiver_confirmed_at=now - timedelta(hours=8, minutes=15),
        status=StageStatus.CONFIRMED,
    )
    st2_2 = ShipmentStage(
        id=uuid.uuid4(),
        shipment_id=s2.id,
        stage_order=2,
        stage_name="Highway Transit to New Mangalore Port",
        is_sea_leg=False,
        origin_lat=12.9310,
        origin_lng=74.8100,
        dest_lat=12.9255,
        dest_lng=74.8058,
        giver_id=logistics.id,
        receiver_id=port_auth.id,
        expected_deadline=now - timedelta(hours=5),
        giver_confirmed_at=now - timedelta(hours=2, minutes=10),
        receiver_confirmed_at=now - timedelta(hours=2),
        status=StageStatus.LATE,
    )
    db.add_all([st2_1, st2_2])
    db.flush()

    append_ledger_entry(
        db=db,
        shipment_id=s2.id,
        stage_id=st2_1.id,
        giver_scanned_at=now - timedelta(hours=9),
        receiver_scanned_at=now - timedelta(hours=8, minutes=15),
        gps_lat=12.9310,
        gps_lng=74.8100,
        synced_from_offline=False,
    )
    append_ledger_entry(
        db=db,
        shipment_id=s2.id,
        stage_id=st2_2.id,
        giver_scanned_at=now - timedelta(hours=2, minutes=10),
        receiver_scanned_at=now - timedelta(hours=2),
        gps_lat=12.9255,
        gps_lng=74.8058,
        synced_from_offline=False,
    )

    delay_mins = 180  # 3 hours -> ceil(180/60) * 2500 = 7500.00 INR
    penalty_amt = Decimal("7500.00")
    weather_snap = {
        "latitude": 12.9255,
        "longitude": 74.8058,
        "coordinate_mode": "SCAN_GPS",
        "observed_at_utc": (now - timedelta(hours=2)).isoformat(),
        "wind_speed_kmh": 14.2,
        "precipitation_mm": 0.0,
        "wave_height_m": 0.0,
        "sources": ["open-meteo-forecast"],
        "diagnostics": [],
    }
    explanation_text = _deterministic_explanation(
        shipment=s2,
        stage=st2_2,
        delay_minutes=delay_mins,
        verdict_type=VerdictType.NEGLIGENCE,
        penalty_amount=penalty_amt,
        weather_evidence=weather_snap,
    )

    verdict_id = uuid.uuid4()
    v2 = VerdictAndPenalty(
        id=verdict_id,
        shipment_id=s2.id,
        stage_id=st2_2.id,
        custodian_id=logistics.id,
        delay_minutes=delay_mins,
        weather_evidence_json=weather_snap,
        verdict_type=VerdictType.NEGLIGENCE,
        penalty_amount=penalty_amt,
        llm_explanation=explanation_text,
        pdf_report_url=f"/api/v1/verdicts/{verdict_id}/pdf",
        resolution_status=ResolutionStatus.PENDING,
    )
    db.add(v2)
    db.flush()

    ledger_s2 = (
        db.query(ScanLedger)
        .filter(ScanLedger.shipment_id == s2.id)
        .order_by(ScanLedger.sequence_number.asc(), ScanLedger.created_at.asc())
        .all()
    )
    chain_ok, _, _, _, _ = verify_shipment_chain(db, s2)
    generate_verdict_pdf(v2, s2, st2_2, logistics, ledger_s2, chain_ok)

    db.commit()


if __name__ == "__main__":
    Base.metadata.create_all(bind=engine)
    session = SessionLocal()
    try:
        seed_database(session)
        print("Garud Drishti database seeded successfully.")
    finally:
        session.close()
