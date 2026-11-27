import enum
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Enum as SAEnum,
    Float,
    ForeignKey,
    Integer,
    JSON,
    Numeric,
    String,
    Text,
)
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.types import CHAR, TypeDecorator
from app.db.database import Base


class GUID(TypeDecorator):
    """Platform-independent GUID/UUID type supporting PostgreSQL and SQLite."""

    impl = CHAR
    cache_ok = True

    def load_dialect_impl(self, dialect):
        if dialect.name == "postgresql":
            return dialect.type_descriptor(PG_UUID(as_uuid=True))
        return dialect.type_descriptor(CHAR(36))

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        if isinstance(value, uuid.UUID):
            val_str = str(value)
        else:
            val_str = str(uuid.UUID(str(value)))
        if dialect.name == "postgresql":
            return uuid.UUID(val_str)
        return val_str

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        if isinstance(value, uuid.UUID):
            return value
        return uuid.UUID(str(value))


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class UserRole(str, enum.Enum):
    EXPORTER_IMPORTER = "EXPORTER_IMPORTER"
    LOGISTICS = "LOGISTICS"
    PORT_AUTHORITY = "PORT_AUTHORITY"


class ShipmentStatus(str, enum.Enum):
    CREATED = "CREATED"
    IN_TRANSIT = "IN_TRANSIT"
    DELAYED = "DELAYED"
    COMPLETED = "COMPLETED"


class StageStatus(str, enum.Enum):
    PENDING = "PENDING"
    GIVER_SCANNED = "GIVER_SCANNED"
    CONFIRMED = "CONFIRMED"
    LATE = "LATE"
    MISSED = "MISSED"


class VerdictType(str, enum.Enum):
    WEATHER_FORCE_MAJEURE = "WEATHER_FORCE_MAJEURE"
    NEGLIGENCE = "NEGLIGENCE"
    UNVERIFIED = "UNVERIFIED"


class ResolutionStatus(str, enum.Enum):
    PENDING = "PENDING"
    SETTLED = "SETTLED"
    DISPUTED = "DISPUTED"


class User(Base):
    __tablename__ = "users"

    id = Column(GUID(), primary_key=True, default=uuid.uuid4)
    name = Column(String(180), nullable=False)
    email = Column(String(255), unique=True, nullable=False, index=True)
    password_hash = Column(String(255), nullable=False)
    role = Column(SAEnum(UserRole), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)


class Shipment(Base):
    __tablename__ = "shipments"

    id = Column(GUID(), primary_key=True, default=uuid.uuid4)
    shipment_code = Column(String(64), unique=True, nullable=False, index=True)
    cargo_description = Column(Text, nullable=False)
    origin_name = Column(String(200), nullable=False)
    destination_name = Column(String(200), nullable=False)
    exporter_id = Column(GUID(), ForeignKey("users.id"), nullable=False, index=True)
    importer_id = Column(GUID(), ForeignKey("users.id"), nullable=True, index=True)
    qr_token = Column(Text, unique=True, nullable=False)
    status = Column(SAEnum(ShipmentStatus), default=ShipmentStatus.CREATED, nullable=False)

    wind_threshold_kmh = Column(Float, default=45.0, nullable=False)
    wave_threshold_m = Column(Float, default=2.5, nullable=False)
    penalty_rate_per_hr = Column(Numeric(12, 2), default=Decimal("2500.00"), nullable=False)
    weather_penalty_waived = Column(Boolean, default=True, nullable=False)

    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)


class ShipmentStage(Base):
    __tablename__ = "shipment_stages"

    id = Column(GUID(), primary_key=True, default=uuid.uuid4)
    shipment_id = Column(GUID(), ForeignKey("shipments.id", ondelete="CASCADE"), nullable=False, index=True)
    stage_order = Column(Integer, nullable=False)
    stage_name = Column(String(220), nullable=False)
    is_sea_leg = Column(Boolean, default=False, nullable=False)

    origin_lat = Column(Float, nullable=False)
    origin_lng = Column(Float, nullable=False)
    dest_lat = Column(Float, nullable=False)
    dest_lng = Column(Float, nullable=False)

    giver_id = Column(GUID(), ForeignKey("users.id"), nullable=False, index=True)
    receiver_id = Column(GUID(), ForeignKey("users.id"), nullable=False, index=True)

    expected_deadline = Column(DateTime(timezone=True), nullable=False)
    giver_confirmed_at = Column(DateTime(timezone=True), nullable=True)
    receiver_confirmed_at = Column(DateTime(timezone=True), nullable=True)
    giver_gps_lat = Column(Float, nullable=True)
    giver_gps_lng = Column(Float, nullable=True)
    status = Column(SAEnum(StageStatus), default=StageStatus.PENDING, nullable=False)


class ScanLedger(Base):
    __tablename__ = "scan_ledger"

    id = Column(GUID(), primary_key=True, default=uuid.uuid4)
    shipment_id = Column(GUID(), ForeignKey("shipments.id", ondelete="CASCADE"), nullable=False, index=True)
    stage_id = Column(GUID(), ForeignKey("shipment_stages.id", ondelete="CASCADE"), nullable=False, index=True)
    sequence_number = Column(Integer, nullable=False, default=1)

    giver_scanned_at = Column(DateTime(timezone=True), nullable=False)
    receiver_scanned_at = Column(DateTime(timezone=True), nullable=False)
    both_confirmed = Column(Boolean, default=True, nullable=False)

    gps_lat = Column(Float, nullable=False)
    gps_lng = Column(Float, nullable=False)

    previous_hash = Column(String(64), nullable=False)
    current_hash = Column(String(64), unique=True, nullable=False)
    synced_from_offline = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)


class VerdictAndPenalty(Base):
    __tablename__ = "verdicts_and_penalties"

    id = Column(GUID(), primary_key=True, default=uuid.uuid4)
    shipment_id = Column(GUID(), ForeignKey("shipments.id", ondelete="CASCADE"), nullable=False, index=True)
    stage_id = Column(GUID(), ForeignKey("shipment_stages.id", ondelete="CASCADE"), nullable=False, index=True)
    custodian_id = Column(GUID(), ForeignKey("users.id"), nullable=False, index=True)

    delay_minutes = Column(Integer, nullable=False)
    weather_evidence_json = Column(JSON, nullable=False)
    verdict_type = Column(SAEnum(VerdictType), nullable=False)
    penalty_amount = Column(Numeric(12, 2), nullable=False)
    llm_explanation = Column(Text, nullable=False)
    pdf_report_url = Column(String(500), nullable=False)
    resolution_status = Column(SAEnum(ResolutionStatus), default=ResolutionStatus.PENDING, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)


class Dispute(Base):
    __tablename__ = "disputes"

    id = Column(GUID(), primary_key=True, default=uuid.uuid4)
    verdict_id = Column(GUID(), ForeignKey("verdicts_and_penalties.id", ondelete="CASCADE"), nullable=False, index=True)
    raised_by_id = Column(GUID(), ForeignKey("users.id"), nullable=False, index=True)
    reason = Column(Text, nullable=False)
    evidence_file_url = Column(String(500), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
