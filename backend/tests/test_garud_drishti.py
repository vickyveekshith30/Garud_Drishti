import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

# Use isolated temp SQLite DB & uploads dir inside pytest tmp_path per module/session
TEST_DB_PATH = BACKEND_DIR / "test_garud_suite.db"
TEST_UPLOADS = BACKEND_DIR / "test_uploads_tmp"
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB_PATH}"
os.environ["UPLOAD_DIR"] = str(TEST_UPLOADS)

from app.core.security import create_access_token
from app.db.database import Base, SessionLocal, engine
from app.db.models import ScanLedger, Shipment, ShipmentStage, User, UserRole
from app.main import app
from app.services.weather import fetch_weather_evidence, resolve_evaluation_coordinates
from seed import seed_database


@pytest.fixture(scope="module", autouse=True)
def setup_clean_db():
    if TEST_DB_PATH.exists():
        TEST_DB_PATH.unlink()
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()

    yield

    engine.dispose()
    if TEST_DB_PATH.exists():
        TEST_DB_PATH.unlink()
    if TEST_UPLOADS.exists():
        import shutil
        shutil.rmtree(TEST_UPLOADS, ignore_errors=True)


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


def _login(client: TestClient, email: str, password: str = "Password@123"):
    resp = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    data = resp.json()
    return data["access_token"], data["user"]


def test_seeded_shipments_and_multi_block_chain_integrity(client: TestClient):
    token, _ = _login(client, "exporter@garud.in")
    headers = {"Authorization": f"Bearer {token}"}

    list_resp = client.get("/api/v1/shipments", headers=headers)
    assert list_resp.status_code == 200
    shipments = list_resp.json()
    codes = {s["shipment_code"]: s for s in shipments}
    assert "GD-NMP-2026-101" in codes
    assert "GD-NMP-2026-102" in codes

    # GD-NMP-2026-102 has 2 seeded blocks; chain verification MUST pass deterministically
    s2_id = codes["GD-NMP-2026-102"]["id"]
    verify_resp = client.get(f"/api/v1/shipments/{s2_id}/verify-chain", headers=headers)
    assert verify_resp.status_code == 200
    v_data = verify_resp.json()
    assert v_data["is_valid"] is True
    assert v_data["total_blocks"] == 2
    assert v_data["verified_blocks"] == 2


def test_zero_trust_role_mismatch_and_rbac_guards(client: TestClient):
    _, exporter = _login(client, "exporter@garud.in")
    # Forge valid JWT signature with wrong role claim vs DB
    mismatched_token = create_access_token({"sub": exporter["id"], "role": "PORT_AUTHORITY"})
    me_resp = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {mismatched_token}"})
    assert me_resp.status_code == 401

    # Logistics cannot create shipments
    log_token, _ = _login(client, "logistics@garud.in")
    create_resp = client.post(
        "/api/v1/shipments",
        headers={"Authorization": f"Bearer {log_token}"},
        json={
            "cargo_description": "Test",
            "origin_name": "A",
            "destination_name": "B",
            "stages": [
                {
                    "stage_order": 1,
                    "stage_name": "Leg 1",
                    "is_sea_leg": False,
                    "origin_lat": 12.9,
                    "origin_lng": 74.8,
                    "dest_lat": 12.95,
                    "dest_lng": 74.85,
                    "giver_id": exporter["id"],
                    "receiver_id": exporter["id"],
                    "expected_deadline": (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat(),
                }
            ],
        },
    )
    assert create_resp.status_code == 403


def test_port_authority_only_sees_port_linked_shipments(client: TestClient):
    # Register a second independent port authority
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "name": "Kochi Port Authority",
            "email": "kochi@garud.in",
            "password": "Password@123",
            "role": "PORT_AUTHORITY",
        },
    )
    assert reg.status_code == 201
    kochi_token = reg.json()["access_token"]

    # Kochi should NOT see New Mangalore shipments
    list_resp = client.get("/api/v1/shipments", headers={"Authorization": f"Bearer {kochi_token}"})
    assert list_resp.status_code == 200
    assert list_resp.json() == []

    # Assigned New Mangalore Port Authority DOES see seeded shipments
    nmp_token, _ = _login(client, "port@garud.in")
    nmp_list = client.get("/api/v1/shipments", headers={"Authorization": f"Bearer {nmp_token}"})
    assert nmp_list.status_code == 200
    assert len(nmp_list.json()) >= 2


def test_two_party_handshake_ledger_tampering_and_offline_clock_check(client: TestClient):
    exp_token, exporter = _login(client, "exporter@garud.in")
    log_token, logistics = _login(client, "logistics@garud.in")
    prt_token, port_auth = _login(client, "port@garud.in")
    imp_token, importer = _login(client, "importer@garud.in")

    now = datetime.now(timezone.utc)
    create_resp = client.post(
        "/api/v1/shipments",
        headers={"Authorization": f"Bearer {exp_token}"},
        json={
            "shipment_code": "GD-TEST-HANDSHAKE-01",
            "cargo_description": "Test Spice Container",
            "origin_name": "Mangalore",
            "destination_name": "Mumbai",
            "importer_id": importer["id"],
            "wind_threshold_kmh": 40.0,
            "wave_threshold_m": 2.5,
            "penalty_rate_per_hr": 2000,
            "weather_penalty_waived": True,
            "stages": [
                {
                    "stage_order": 1,
                    "stage_name": "Gate Handover",
                    "is_sea_leg": False,
                    "origin_lat": 12.91,
                    "origin_lng": 74.85,
                    "dest_lat": 12.92,
                    "dest_lng": 74.81,
                    "giver_id": exporter["id"],
                    "receiver_id": logistics["id"],
                    "expected_deadline": (now + timedelta(hours=2)).isoformat(),
                },
                {
                    "stage_order": 2,
                    "stage_name": "Sea Transit",
                    "is_sea_leg": True,
                    "origin_lat": 12.92,
                    "origin_lng": 74.81,
                    "dest_lat": 18.94,
                    "dest_lng": 72.95,
                    "giver_id": logistics["id"],
                    "receiver_id": port_auth["id"],
                    "expected_deadline": (now - timedelta(hours=2)).isoformat(),
                },
            ],
        },
    )
    assert create_resp.status_code == 201, create_resp.text
    ship = create_resp.json()
    qr = ship["qr_token"]
    s1_id = ship["stages"][0]["id"]
    s2_id = ship["stages"][1]["id"]

    # 1. Forged QR rejected
    bad_qr = client.post(
        "/api/v1/scans/confirm",
        headers={"Authorization": f"Bearer {exp_token}"},
        json={"qr_token": qr[:-4] + "ffff", "stage_id": s1_id, "gps_lat": 12.92, "gps_lng": 74.81},
    )
    assert bad_qr.status_code == 400

    # 2. Unrelated party rejected
    unauth = client.post(
        "/api/v1/scans/confirm",
        headers={"Authorization": f"Bearer {imp_token}"},
        json={"qr_token": qr, "stage_id": s1_id, "gps_lat": 12.92, "gps_lng": 74.81},
    )
    assert unauth.status_code == 403

    # 3. Receiver scanning Stage 1 alone MUST NOT finalize ledger
    rec_only = client.post(
        "/api/v1/scans/confirm",
        headers={"Authorization": f"Bearer {log_token}"},
        json={"qr_token": qr, "stage_id": s1_id, "gps_lat": 12.92, "gps_lng": 74.81},
    )
    assert rec_only.status_code == 200
    assert rec_only.json()["both_confirmed"] is False
    assert rec_only.json()["ledger_committed"] is False

    # 4. Giver completes Stage 1 -> ledger block #1 committed with GENESIS
    giv_conf = client.post(
        "/api/v1/scans/confirm",
        headers={"Authorization": f"Bearer {exp_token}"},
        json={"qr_token": qr, "stage_id": s1_id, "gps_lat": 12.91, "gps_lng": 74.85},
    )
    assert giv_conf.status_code == 200
    assert giv_conf.json()["both_confirmed"] is True
    assert giv_conf.json()["ledger_committed"] is True

    # 5. Offline sync rejects future-clock tampering and pre-creation backdating
    sync_bad = client.post(
        "/api/v1/scans/offline-sync",
        headers={"Authorization": f"Bearer {log_token}"},
        json={
            "scans": [
                {
                    "client_queue_id": "q-future",
                    "qr_token": qr,
                    "stage_id": s2_id,
                    "gps_lat": 12.92,
                    "gps_lng": 74.81,
                    "scanned_at": (datetime.now(timezone.utc) + timedelta(hours=3)).isoformat(),
                },
                {
                    "client_queue_id": "q-past",
                    "qr_token": qr,
                    "stage_id": s2_id,
                    "gps_lat": 12.92,
                    "gps_lng": 74.81,
                    "scanned_at": (datetime.now(timezone.utc) - timedelta(days=2)).isoformat(),
                },
            ]
        },
    )
    assert sync_bad.status_code == 200
    assert sync_bad.json()["succeeded_count"] == 0
    assert sync_bad.json()["failed_count"] == 2

    # 6. Late Stage 2 two-party completion under calm mocked weather -> blames GIVER (logistics), NOT receiver!
    calm_weather = {
        "latitude": 15.93,
        "longitude": 73.23,
        "coordinate_mode": "OFFSHORE_MIDSEA_INTERPOLATED",
        "observed_at_utc": datetime.now(timezone.utc).isoformat(),
        "telemetry_available": True,
        "wind_speed_kmh": 15.0,
        "precipitation_mm": 0.0,
        "wave_height_m": 0.8,
        "sources": ["open-meteo-forecast", "open-meteo-marine"],
        "diagnostics": [],
    }
    with patch("app.services.attribution.fetch_weather_evidence", new=AsyncMock(return_value=calm_weather)):
        s2_giv = client.post(
            "/api/v1/scans/confirm",
            headers={"Authorization": f"Bearer {log_token}"},
            json={"qr_token": qr, "stage_id": s2_id, "gps_lat": 15.9, "gps_lng": 73.5},
        )
        assert s2_giv.status_code == 200
        s2_rec = client.post(
            "/api/v1/scans/confirm",
            headers={"Authorization": f"Bearer {prt_token}"},
            json={"qr_token": qr, "stage_id": s2_id, "gps_lat": 18.94, "gps_lng": 72.95},
        )
        assert s2_rec.status_code == 200
        assert s2_rec.json()["stage_status"] == "LATE"
        assert s2_rec.json()["verdict_triggered"] is True

    detail = client.get(f"/api/v1/shipments/{ship['id']}", headers={"Authorization": f"Bearer {exp_token}"}).json()
    assert len(detail["ledger"]) == 2
    assert len(detail["verdicts"]) == 1
    verdict = detail["verdicts"][0]
    assert verdict["verdict_type"] == "NEGLIGENCE"
    # Scan-Avoidance / Custody Rule: Stage 2 late handover must blame Stage 2 Giver (logistics), NOT receiver (port_auth)!
    assert verdict["custodian_id"] == logistics["id"]
    assert verdict["penalty_amount"] > 0

    # 7. PDF download works & Dispute with upload works and appears in shipment detail
    pdf_resp = client.get(verdict["pdf_report_url"], headers={"Authorization": f"Bearer {exp_token}"})
    assert pdf_resp.status_code == 200
    assert pdf_resp.content.startswith(b"%PDF")

    dispute_resp = client.post(
        f"/api/v1/verdicts/{verdict['id']}/dispute",
        headers={"Authorization": f"Bearer {log_token}"},
        data={"reason": "Port berth congestion delayed discharge."},
        files={"evidence_file": ("berth_memo.txt", b"Port Memo #442", "text/plain")},
    )
    assert dispute_resp.status_code == 200
    assert dispute_resp.json()["resolution_status"] == "DISPUTED"

    detail_after = client.get(f"/api/v1/shipments/{ship['id']}", headers={"Authorization": f"Bearer {exp_token}"}).json()
    assert len(detail_after["verdicts"][0]["disputes"]) == 1

    # 8. Manual DB tampering detection
    db = SessionLocal()
    try:
        blk = db.query(ScanLedger).filter(ScanLedger.shipment_id == uuid.UUID(ship["id"])).first()
        blk.gps_lat = 9.999999
        db.commit()
    finally:
        db.close()

    tamper_check = client.get(
        f"/api/v1/shipments/{ship['id']}/verify-chain",
        headers={"Authorization": f"Bearer {exp_token}"},
    )
    assert tamper_check.status_code == 200
    assert tamper_check.json()["is_valid"] is False


def test_midsea_coords_east_and_west_coast_and_force_majeure_waiver(client: TestClient):
    # Verify both West Coast (Arabian Sea) and East Coast (Bay of Bengal) offshore shifts
    west_stage = ShipmentStage(
        is_sea_leg=True, origin_lat=12.918, origin_lng=74.792, dest_lat=18.949, dest_lng=72.951
    )
    w_lat, w_lng, w_mode = resolve_evaluation_coordinates(west_stage)
    assert w_mode == "OFFSHORE_MIDSEA_INTERPOLATED"
    assert w_lng < (74.792 + 72.951) / 2.0  # Shifted west into Arabian Sea

    east_stage = ShipmentStage(
        is_sea_leg=True, origin_lat=13.082, origin_lng=80.290, dest_lat=17.686, dest_lng=83.285
    )
    e_lat, e_lng, e_mode = resolve_evaluation_coordinates(east_stage)
    assert e_mode == "OFFSHORE_MIDSEA_INTERPOLATED"
    assert e_lng > (80.290 + 83.285) / 2.0  # Shifted east into Bay of Bengal

    # Verify weather waiver toggle & UNVERIFIED fallback
    exp_token, exporter = _login(client, "exporter@garud.in")
    _, logistics = _login(client, "logistics@garud.in")
    now = datetime.now(timezone.utc)

    ship_unwaived = client.post(
        "/api/v1/shipments",
        headers={"Authorization": f"Bearer {exp_token}"},
        json={
            "shipment_code": "GD-TEST-WEATHER-02",
            "cargo_description": "Weather Waiver Test",
            "origin_name": "Chennai",
            "destination_name": "Vizag",
            "wind_threshold_kmh": 40.0,
            "wave_threshold_m": 2.0,
            "penalty_rate_per_hr": 1500,
            "weather_penalty_waived": False,
            "stages": [
                {
                    "stage_order": 1,
                    "stage_name": "East Coast Sea Leg",
                    "is_sea_leg": True,
                    "origin_lat": 13.082,
                    "origin_lng": 80.290,
                    "dest_lat": 17.686,
                    "dest_lng": 83.285,
                    "giver_id": exporter["id"],
                    "receiver_id": logistics["id"],
                    "expected_deadline": (now - timedelta(hours=2)).isoformat(),
                }
            ],
        },
    ).json()

    storm_weather = {
        "latitude": e_lat,
        "longitude": e_lng,
        "coordinate_mode": "OFFSHORE_MIDSEA_INTERPOLATED",
        "observed_at_utc": now.isoformat(),
        "telemetry_available": True,
        "wind_speed_kmh": 62.5,
        "precipitation_mm": 18.0,
        "wave_height_m": 3.4,
        "sources": ["open-meteo-forecast", "open-meteo-marine"],
        "diagnostics": [],
    }
    with patch("app.services.attribution.fetch_weather_evidence", new=AsyncMock(return_value=storm_weather)):
        chk = client.post(
            f"/api/v1/shipments/{ship_unwaived['id']}/check-delays",
            headers={"Authorization": f"Bearer {exp_token}"},
        )
        assert chk.status_code == 200

    det = client.get(
        f"/api/v1/shipments/{ship_unwaived['id']}",
        headers={"Authorization": f"Bearer {exp_token}"},
    ).json()
    assert det["stages"][0]["status"] == "MISSED"
    v = det["verdicts"][0]
    assert v["verdict_type"] == "WEATHER_FORCE_MAJEURE"
    assert v["custodian_id"] == exporter["id"]
    assert v["penalty_amount"] >= 3000.0  # weather_penalty_waived=False charges contracted rate


def test_open_meteo_hourly_timestamp_matching_unverified_and_verdict_rbac(client: TestClient):
    import asyncio
    from unittest.mock import MagicMock

    target_time = datetime(2026, 11, 26, 14, 20, tzinfo=timezone.utc)
    sea_stage = ShipmentStage(
        is_sea_leg=True, origin_lat=12.918, origin_lng=74.792, dest_lat=18.949, dest_lng=72.951
    )

    class _Resp:
        def __init__(self, status_code, payload):
            self.status_code = status_code
            self._payload = payload

        def json(self):
            return self._payload

    forecast_payload = {
        "current": {"wind_speed_10m": 5.0, "precipitation": 0.0},
        "hourly": {
            "time": ["2026-11-26T13:00", "2026-11-26T14:00", "2026-11-26T15:00"],
            "wind_speed_10m": [12.0, 54.5, 19.0],
            "precipitation": [0.0, 11.2, 0.4],
        },
    }
    marine_payload = {
        "current": {"wave_height": 0.4},
        "hourly": {
            "time": ["2026-11-26T13:00", "2026-11-26T14:00", "2026-11-26T15:00"],
            "wave_height": [0.9, 3.8, 1.2],
        },
    }

    async def _mock_get(url, *args, **kwargs):
        if "marine-api.open-meteo.com" in url:
            return _Resp(200, marine_payload)
        return _Resp(200, forecast_payload)

    mock_client = MagicMock()
    mock_client.get = AsyncMock(side_effect=_mock_get)
    mock_cm = MagicMock()
    mock_cm.__aenter__ = AsyncMock(return_value=mock_client)
    mock_cm.__aexit__ = AsyncMock(return_value=None)

    with patch("app.services.weather.httpx.AsyncClient", return_value=mock_cm):
        evidence = asyncio.run(fetch_weather_evidence(sea_stage, target_time))

    # Must pick the 14:00 hourly reading matching target_time, NOT the 5.0 km/h current reading!
    assert evidence["telemetry_available"] is True
    assert evidence["wind_speed_kmh"] == 54.5
    assert evidence["wave_height_m"] == 3.8
    assert evidence["precipitation_mm"] == 11.2

    # When Open-Meteo is unreachable, verdict must become UNVERIFIED (INR 0) rather than NEGLIGENCE
    exp_token, exporter = _login(client, "exporter@garud.in")
    _, logistics = _login(client, "logistics@garud.in")
    kochi_token, _ = _login(client, "kochi@garud.in")
    now = datetime.now(timezone.utc)
    ship_unverified = client.post(
        "/api/v1/shipments",
        headers={"Authorization": f"Bearer {exp_token}"},
        json={
            "shipment_code": "GD-TEST-UNVERIFIED-03",
            "cargo_description": "Telemetry Outage Test",
            "origin_name": "Mangalore",
            "destination_name": "Kochi",
            "stages": [
                {
                    "stage_order": 1,
                    "stage_name": "Highway Transit",
                    "is_sea_leg": False,
                    "origin_lat": 12.91,
                    "origin_lng": 74.85,
                    "dest_lat": 12.92,
                    "dest_lng": 74.81,
                    "giver_id": exporter["id"],
                    "receiver_id": logistics["id"],
                    "expected_deadline": (now - timedelta(hours=1)).isoformat(),
                }
            ],
        },
    ).json()

    unavailable_weather = {
        "latitude": 12.92,
        "longitude": 74.81,
        "coordinate_mode": "STAGE_DESTINATION_FALLBACK",
        "observed_at_utc": now.isoformat(),
        "telemetry_available": False,
        "wind_speed_kmh": 0.0,
        "precipitation_mm": 0.0,
        "wave_height_m": 0.0,
        "sources": ["telemetry-unavailable"],
        "diagnostics": ["network_error:ConnectError"],
    }
    with patch("app.services.attribution.fetch_weather_evidence", new=AsyncMock(return_value=unavailable_weather)):
        client.post(
            f"/api/v1/shipments/{ship_unverified['id']}/check-delays",
            headers={"Authorization": f"Bearer {exp_token}"},
        )

    det = client.get(
        f"/api/v1/shipments/{ship_unverified['id']}",
        headers={"Authorization": f"Bearer {exp_token}"},
    ).json()
    v = det["verdicts"][0]
    assert v["verdict_type"] == "UNVERIFIED"
    assert v["penalty_amount"] == 0.0

    # Unlinked Port Authority (kochi@garud.in) must receive 403 on verdict endpoints
    for method, url in [
        ("GET", f"/api/v1/verdicts/{v['id']}"),
        ("GET", f"/api/v1/verdicts/{v['id']}/pdf"),
        ("POST", f"/api/v1/verdicts/{v['id']}/accept"),
    ]:
        r = client.request(method, url, headers={"Authorization": f"Bearer {kochi_token}"})
        assert r.status_code == 403

    # Authorized stakeholder can settle verdict and cannot re-dispute settled verdict
    acc = client.post(f"/api/v1/verdicts/{v['id']}/accept", headers={"Authorization": f"Bearer {exp_token}"})
    assert acc.status_code == 200
    assert acc.json()["resolution_status"] == "SETTLED"

    dup_disp = client.post(
        f"/api/v1/verdicts/{v['id']}/dispute",
        headers={"Authorization": f"Bearer {exp_token}"},
        data={"reason": "Late dispute attempt"},
    )
    assert dup_disp.status_code == 409
