import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any, Dict, List, Optional
from pydantic import BaseModel
from app.db.models import ResolutionStatus, VerdictType


class DisputeResponse(BaseModel):
    id: uuid.UUID
    verdict_id: uuid.UUID
    raised_by_id: uuid.UUID
    raised_by_name: Optional[str] = None
    reason: str
    evidence_file_url: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True


class VerdictResponse(BaseModel):
    id: uuid.UUID
    shipment_id: uuid.UUID
    shipment_code: Optional[str] = None
    stage_id: uuid.UUID
    stage_name: Optional[str] = None
    custodian_id: uuid.UUID
    custodian_name: Optional[str] = None
    delay_minutes: int
    weather_evidence_json: Dict[str, Any]
    verdict_type: VerdictType
    penalty_amount: Decimal
    llm_explanation: str
    pdf_report_url: str
    resolution_status: ResolutionStatus
    created_at: datetime
    disputes: List[DisputeResponse] = []

    class Config:
        from_attributes = True


class DelayCheckResponse(BaseModel):
    shipment_id: uuid.UUID
    newly_created_verdicts: int
    updated_verdicts: int
    verdicts: List[VerdictResponse]
