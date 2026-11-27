import uuid
from datetime import datetime
from decimal import Decimal
from typing import List, Optional
from pydantic import BaseModel, Field
from app.db.models import ShipmentStatus, StageStatus


class StageCreateInput(BaseModel):
    stage_order: int = Field(..., ge=1)
    stage_name: str = Field(..., min_length=2, max_length=220)
    is_sea_leg: bool = False
    origin_lat: float = Field(..., ge=-90, le=90)
    origin_lng: float = Field(..., ge=-180, le=180)
    dest_lat: float = Field(..., ge=-90, le=90)
    dest_lng: float = Field(..., ge=-180, le=180)
    giver_id: uuid.UUID
    receiver_id: uuid.UUID
    expected_deadline: datetime


class ShipmentCreateRequest(BaseModel):
    shipment_code: Optional[str] = Field(default=None, max_length=64)
    cargo_description: str = Field(..., min_length=2)
    origin_name: str = Field(..., min_length=2, max_length=200)
    destination_name: str = Field(..., min_length=2, max_length=200)
    importer_id: Optional[uuid.UUID] = None
    wind_threshold_kmh: float = Field(default=45.0, gt=0)
    wave_threshold_m: float = Field(default=2.5, gt=0)
    penalty_rate_per_hr: Decimal = Field(default=Decimal("2500.00"), ge=0)
    weather_penalty_waived: bool = True
    stages: List[StageCreateInput] = Field(..., min_length=1)


class StageResponse(BaseModel):
    id: uuid.UUID
    shipment_id: uuid.UUID
    stage_order: int
    stage_name: str
    is_sea_leg: bool
    origin_lat: float
    origin_lng: float
    dest_lat: float
    dest_lng: float
    giver_id: uuid.UUID
    giver_name: Optional[str] = None
    receiver_id: uuid.UUID
    receiver_name: Optional[str] = None
    expected_deadline: datetime
    giver_confirmed_at: Optional[datetime] = None
    receiver_confirmed_at: Optional[datetime] = None
    giver_gps_lat: Optional[float] = None
    giver_gps_lng: Optional[float] = None
    status: StageStatus

    class Config:
        from_attributes = True


class LedgerBlockResponse(BaseModel):
    id: uuid.UUID
    shipment_id: uuid.UUID
    stage_id: uuid.UUID
    sequence_number: int
    giver_scanned_at: datetime
    receiver_scanned_at: datetime
    both_confirmed: bool
    gps_lat: float
    gps_lng: float
    previous_hash: str
    current_hash: str
    synced_from_offline: bool
    created_at: datetime

    class Config:
        from_attributes = True


class ShipmentSummaryResponse(BaseModel):
    id: uuid.UUID
    shipment_code: str
    cargo_description: str
    origin_name: str
    destination_name: str
    exporter_id: uuid.UUID
    exporter_name: Optional[str] = None
    importer_id: Optional[uuid.UUID] = None
    importer_name: Optional[str] = None
    qr_token: str
    status: ShipmentStatus
    wind_threshold_kmh: float
    wave_threshold_m: float
    penalty_rate_per_hr: Decimal
    weather_penalty_waived: bool
    created_at: datetime
    stages_count: int = 0
    active_verdicts_count: int = 0

    class Config:
        from_attributes = True


class ShipmentDetailResponse(ShipmentSummaryResponse):
    stages: List[StageResponse] = []
    ledger: List[LedgerBlockResponse] = []
    verdicts: List[dict] = []


class ChainVerificationResponse(BaseModel):
    shipment_id: uuid.UUID
    shipment_code: str
    is_valid: bool
    total_blocks: int
    verified_blocks: int
    broken_at_block: Optional[int] = None
    message: str
