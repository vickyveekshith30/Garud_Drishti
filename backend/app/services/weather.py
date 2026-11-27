from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
import httpx
from app.db.models import ShipmentStage


def resolve_evaluation_coordinates(
    stage: ShipmentStage, gps_lat: float | None = None, gps_lng: float | None = None
) -> Tuple[float, float, str]:
    """
    For sea legs, interpolate an offshore midpoint between origin and destination
    shifted seaward (westward into Arabian Sea when lng < 77.5, eastward into Bay of Bengal otherwise)
    so mid-sea marine weather is evaluated rather than seashore coordinates.
    """
    if stage.is_sea_leg:
        mid_lat = round((float(stage.origin_lat) + float(stage.dest_lat)) / 2.0, 6)
        raw_mid_lng = (float(stage.origin_lng) + float(stage.dest_lng)) / 2.0
        seaward_offset = -0.65 if raw_mid_lng < 77.5 else 0.65
        mid_lng = round(raw_mid_lng + seaward_offset, 6)
        return mid_lat, mid_lng, "OFFSHORE_MIDSEA_INTERPOLATED"

    if gps_lat is not None and gps_lng is not None and not (gps_lat == 0.0 and gps_lng == 0.0):
        return round(float(gps_lat), 6), round(float(gps_lng), 6), "SCAN_GPS"

    return round(float(stage.dest_lat), 6), round(float(stage.dest_lng), 6), "STAGE_DESTINATION_FALLBACK"


def _extract_hourly_value(
    hourly_block: Dict[str, Any],
    key: str,
    target_time: datetime,
) -> Optional[float]:
    times: List[str] = hourly_block.get("time") or []
    values: List[Any] = hourly_block.get(key) or []
    if not times or not values or len(times) != len(values):
        return None

    target_hour = target_time.replace(minute=0, second=0, microsecond=0)
    best_idx = None
    best_diff = None

    for idx, t_str in enumerate(times):
        if values[idx] is None:
            continue
        try:
            parsed = datetime.fromisoformat(t_str.replace("Z", "+00:00"))
            if parsed.tzinfo is None:
                parsed = parsed.replace(tzinfo=timezone.utc)
            diff = abs((parsed - target_hour).total_seconds())
            if best_diff is None or diff < best_diff:
                best_diff = diff
                best_idx = idx
        except ValueError:
            continue

    if best_idx is not None and best_diff is not None and best_diff <= 7200:
        return float(values[best_idx])
    return None


async def fetch_weather_evidence(
    stage: ShipmentStage,
    incident_time: datetime,
    gps_lat: float | None = None,
    gps_lng: float | None = None,
) -> Dict[str, Any]:
    lat, lng, coord_mode = resolve_evaluation_coordinates(stage, gps_lat, gps_lng)
    if incident_time.tzinfo is None:
        incident_time = incident_time.replace(tzinfo=timezone.utc)
    else:
        incident_time = incident_time.astimezone(timezone.utc)

    now_utc = datetime.now(timezone.utc)
    target_date = incident_time.strftime("%Y-%m-%d")
    use_archive = (now_utc - incident_time) > timedelta(days=5)

    if use_archive:
        weather_url = (
            f"https://archive-api.open-meteo.com/v1/archive"
            f"?latitude={lat}&longitude={lng}"
            f"&start_date={target_date}&end_date={target_date}"
            f"&hourly=wind_speed_10m,precipitation&timezone=UTC"
        )
    else:
        weather_url = (
            f"https://api.open-meteo.com/v1/forecast"
            f"?latitude={lat}&longitude={lng}"
            f"&start_date={target_date}&end_date={target_date}"
            f"&current=wind_speed_10m,precipitation&hourly=wind_speed_10m,precipitation&timezone=UTC"
        )

    marine_url = (
        f"https://marine-api.open-meteo.com/v1/marine"
        f"?latitude={lat}&longitude={lng}"
        f"&start_date={target_date}&end_date={target_date}"
        f"&current=wave_height,wind_wave_height&hourly=wave_height,wind_wave_height&timezone=UTC"
    )

    wind_speed_kmh: float | None = None
    precipitation_mm: float | None = None
    wave_height_m: float | None = None
    sources_used: list[str] = []
    errors: list[str] = []

    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            w_resp = await client.get(weather_url)
            if w_resp.status_code == 200:
                w_data = w_resp.json()
                sources_used.append("open-meteo-archive" if use_archive else "open-meteo-forecast")
                hourly = w_data.get("hourly") or {}
                wind_speed_kmh = _extract_hourly_value(hourly, "wind_speed_10m", incident_time)
                precipitation_mm = _extract_hourly_value(hourly, "precipitation", incident_time)

                curr = w_data.get("current") or {}
                if wind_speed_kmh is None and curr.get("wind_speed_10m") is not None:
                    wind_speed_kmh = float(curr["wind_speed_10m"])
                if precipitation_mm is None and curr.get("precipitation") is not None:
                    precipitation_mm = float(curr["precipitation"])
            else:
                errors.append(f"forecast_http_{w_resp.status_code}")

            if stage.is_sea_leg:
                m_resp = await client.get(marine_url)
                if m_resp.status_code == 200:
                    m_data = m_resp.json()
                    sources_used.append("open-meteo-marine")
                    m_hourly = m_data.get("hourly") or {}
                    wave_height_m = _extract_hourly_value(m_hourly, "wave_height", incident_time)
                    if wave_height_m is None:
                        wave_height_m = _extract_hourly_value(m_hourly, "wind_wave_height", incident_time)

                    m_curr = m_data.get("current") or {}
                    if wave_height_m is None:
                        val = m_curr.get("wave_height") or m_curr.get("wind_wave_height")
                        if val is not None:
                            wave_height_m = float(val)
                else:
                    errors.append(f"marine_http_{m_resp.status_code}")
    except Exception as exc:
        errors.append(f"network_error:{type(exc).__name__}")

    telemetry_available = wind_speed_kmh is not None or (stage.is_sea_leg and wave_height_m is not None)
    if not telemetry_available:
        sources_used.append("telemetry-unavailable")

    return {
        "latitude": lat,
        "longitude": lng,
        "coordinate_mode": coord_mode,
        "observed_at_utc": incident_time.isoformat(),
        "telemetry_available": telemetry_available,
        "wind_speed_kmh": round(float(wind_speed_kmh), 2) if wind_speed_kmh is not None else 0.0,
        "precipitation_mm": round(float(precipitation_mm), 2) if precipitation_mm is not None else 0.0,
        "wave_height_m": round(float(wave_height_m), 2) if wave_height_m is not None else 0.0,
        "sources": sources_used,
        "diagnostics": errors,
    }
