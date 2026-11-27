import hashlib
import uuid
from datetime import datetime, timezone
from typing import List, Tuple
from sqlalchemy.orm import Session
from app.db.models import ScanLedger, Shipment


def _normalize_dt(dt: datetime | None) -> str:
    if dt is None:
        return ""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    else:
        dt = dt.astimezone(timezone.utc)
    return dt.isoformat()


def compute_ledger_hash(
    shipment_id: uuid.UUID | str,
    stage_id: uuid.UUID | str,
    sequence_number: int,
    giver_scanned_at: datetime,
    receiver_scanned_at: datetime,
    both_confirmed: bool,
    gps_lat: float,
    gps_lng: float,
    synced_from_offline: bool,
    previous_hash: str,
) -> str:
    raw_string = (
        f"{str(shipment_id)}|"
        f"{str(stage_id)}|"
        f"{int(sequence_number)}|"
        f"{_normalize_dt(giver_scanned_at)}|"
        f"{_normalize_dt(receiver_scanned_at)}|"
        f"{bool(both_confirmed)}|"
        f"{float(gps_lat):.6f}|"
        f"{float(gps_lng):.6f}|"
        f"{bool(synced_from_offline)}|"
        f"{previous_hash}"
    )
    return hashlib.sha256(raw_string.encode("utf-8")).hexdigest()


def get_ordered_blocks(db: Session, shipment_id: uuid.UUID) -> List[ScanLedger]:
    return (
        db.query(ScanLedger)
        .filter(ScanLedger.shipment_id == shipment_id)
        .order_by(ScanLedger.sequence_number.asc(), ScanLedger.created_at.asc())
        .all()
    )


def get_last_hash_for_shipment(db: Session, shipment_id: uuid.UUID) -> Tuple[str, int]:
    blocks = get_ordered_blocks(db, shipment_id)
    if not blocks:
        return "GENESIS", 1
    return blocks[-1].current_hash, blocks[-1].sequence_number + 1


def append_ledger_entry(
    db: Session,
    shipment_id: uuid.UUID,
    stage_id: uuid.UUID,
    giver_scanned_at: datetime,
    receiver_scanned_at: datetime,
    gps_lat: float,
    gps_lng: float,
    synced_from_offline: bool = False,
) -> ScanLedger:
    existing = (
        db.query(ScanLedger)
        .filter(ScanLedger.shipment_id == shipment_id, ScanLedger.stage_id == stage_id)
        .first()
    )
    if existing:
        return existing

    previous_hash, next_seq = get_last_hash_for_shipment(db, shipment_id)
    current_hash = compute_ledger_hash(
        shipment_id=shipment_id,
        stage_id=stage_id,
        sequence_number=next_seq,
        giver_scanned_at=giver_scanned_at,
        receiver_scanned_at=receiver_scanned_at,
        both_confirmed=True,
        gps_lat=gps_lat,
        gps_lng=gps_lng,
        synced_from_offline=synced_from_offline,
        previous_hash=previous_hash,
    )

    entry = ScanLedger(
        shipment_id=shipment_id,
        stage_id=stage_id,
        sequence_number=next_seq,
        giver_scanned_at=giver_scanned_at,
        receiver_scanned_at=receiver_scanned_at,
        both_confirmed=True,
        gps_lat=float(gps_lat),
        gps_lng=float(gps_lng),
        previous_hash=previous_hash,
        current_hash=current_hash,
        synced_from_offline=synced_from_offline,
    )
    db.add(entry)
    db.flush()
    return entry


def verify_shipment_chain(db: Session, shipment: Shipment) -> Tuple[bool, int, int, int | None, str]:
    blocks = get_ordered_blocks(db, shipment.id)
    total = len(blocks)
    if total == 0:
        return True, 0, 0, None, "No ledger blocks committed yet; chain initialized at GENESIS."

    expected_prev = "GENESIS"
    verified = 0

    for idx, block in enumerate(blocks, start=1):
        if block.sequence_number != idx:
            return (
                False,
                total,
                verified,
                idx,
                f"Chain sequence broken at block #{idx}: expected sequence_number={idx}, got {block.sequence_number}.",
            )

        if not block.both_confirmed:
            return (
                False,
                total,
                verified,
                idx,
                f"Invalid block #{idx}: both_confirmed flag is false.",
            )

        if block.previous_hash != expected_prev:
            return (
                False,
                total,
                verified,
                idx,
                f"Chain link broken at block #{idx}: expected previous_hash={expected_prev[:12]}..., got {block.previous_hash[:12]}...",
            )

        recomputed = compute_ledger_hash(
            shipment_id=block.shipment_id,
            stage_id=block.stage_id,
            sequence_number=block.sequence_number,
            giver_scanned_at=block.giver_scanned_at,
            receiver_scanned_at=block.receiver_scanned_at,
            both_confirmed=block.both_confirmed,
            gps_lat=block.gps_lat,
            gps_lng=block.gps_lng,
            synced_from_offline=block.synced_from_offline,
            previous_hash=block.previous_hash,
        )
        if recomputed != block.current_hash:
            return (
                False,
                total,
                verified,
                idx,
                f"Hash mismatch at block #{idx}: stored data or hash was tampered with.",
            )

        expected_prev = block.current_hash
        verified += 1

    return True, total, verified, None, f"All {total} SHA-256 hash-chained ledger blocks verified intact."
