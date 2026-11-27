import base64
import hashlib
import hmac
import json
import uuid
from typing import Any, Dict
from app.core.config import settings


def generate_signed_qr_token(shipment_id: uuid.UUID, shipment_code: str, exporter_id: uuid.UUID) -> str:
    payload: Dict[str, Any] = {
        "v": 1,
        "shipment_id": str(shipment_id),
        "shipment_code": shipment_code,
        "exporter_id": str(exporter_id),
        "nonce": uuid.uuid4().hex[:16],
    }
    payload_bytes = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    payload_b64 = base64.urlsafe_b64encode(payload_bytes).decode("utf-8").rstrip("=")
    signature = hmac.new(
        settings.QR_SIGNING_SECRET.encode("utf-8"),
        payload_b64.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return f"GD1.{payload_b64}.{signature}"


def verify_signed_qr_token(token: str) -> Dict[str, Any]:
    if not token or not isinstance(token, str):
        raise ValueError("QR token is empty or invalid.")
    parts = token.strip().split(".")
    if len(parts) != 3 or parts[0] != "GD1":
        raise ValueError("Malformed Garud Drishti QR token format.")

    _, payload_b64, provided_sig = parts
    expected_sig = hmac.new(
        settings.QR_SIGNING_SECRET.encode("utf-8"),
        payload_b64.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()

    if not hmac.compare_digest(expected_sig, provided_sig):
        raise ValueError("QR token signature verification failed: possible forged or tampered QR code.")

    padded = payload_b64 + "=" * (-len(payload_b64) % 4)
    try:
        payload_json = base64.urlsafe_b64decode(padded.encode("utf-8")).decode("utf-8")
        data = json.loads(payload_json)
    except Exception as exc:
        raise ValueError("Unable to decode QR payload.") from exc

    if "shipment_id" not in data or "shipment_code" not in data:
        raise ValueError("QR payload missing required shipment identifiers.")

    return data
