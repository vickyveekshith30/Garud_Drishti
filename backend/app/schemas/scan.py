import uuid
from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel, Field


class ScanConfirmRequest(BaseModel):
    qr_token: str = Field(..., min_length=10)
    stage_id: uuid.UUID
    gps_lat: float = Field(..., ge=-90, le=90)
    gps_lng: float = Field(..., ge=-180, le=180)
    scanned_at: Optional[datetime] = None
    synced_from_offline: bool = False


class OfflineScanItem(BaseModel):
    qr_token: str = Field(..., min_length=10)
    stage_id: uuid.UUID
    gps_lat: float = Field(..., ge=-90, le=90)
    gps_lng: float = Field(..., ge=-180, le=180)
    scanned_at: datetime
    client_queue_id: Optional[str] = None


class OfflineSyncRequest(BaseModel):
    scans: List[OfflineScanItem] = Field(..., min_length=1)


class ScanConfirmResponse(BaseModel):
    stage_id: uuid.UUID
    stage_status: str
    shipment_status: str
    role_recorded: str
    both_confirmed: bool
    ledger_committed: bool
    current_hash: Optional[str] = None
    verdict_triggered: bool = False
    message: str


class OfflineSyncItemResult(BaseModel):
    client_queue_id: Optional[str] = None
    stage_id: uuid.UUID
    success: bool
    message: str
    current_hash: Optional[str] = None


class OfflineSyncResponse(BaseModel):
    processed_count: int
    succeeded_count: int
    failed_count: int
    results: List[OfflineSyncItemResult]
