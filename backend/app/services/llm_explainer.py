from datetime import timezone
from decimal import Decimal
from typing import Any, Dict
import httpx
from app.core.config import settings
from app.db.models import Shipment, ShipmentStage, VerdictType


def _fmt_dt(dt) -> str:
    if dt is None:
        return "Not recorded"
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")


def _deterministic_explanation(
    shipment: Shipment,
    stage: ShipmentStage,
    delay_minutes: int,
    verdict_type: VerdictType,
    penalty_amount: Decimal,
    weather_evidence: Dict[str, Any],
) -> str:
    hours_delayed = max(1, (delay_minutes + 59) // 60)
    wind = weather_evidence.get("wind_speed_kmh", 0.0)
    waves = weather_evidence.get("wave_height_m", 0.0)
    precip = weather_evidence.get("precipitation_mm", 0.0)
    lat = weather_evidence.get("latitude", stage.dest_lat)
    lng = weather_evidence.get("longitude", stage.dest_lng)
    coord_mode = weather_evidence.get("coordinate_mode", "STAGE_COORDS")
    expected_str = _fmt_dt(stage.expected_deadline)
    actual_str = _fmt_dt(stage.receiver_confirmed_at or stage.giver_confirmed_at)

    if verdict_type == VerdictType.WEATHER_FORCE_MAJEURE:
        return (
            f"Shipment {shipment.shipment_code} experienced a {delay_minutes}-minute delay ({hours_delayed} billed hour(s)) "
            f"on stage '{stage.stage_name}' (Expected SLA: {expected_str}; Actual/Eval: {actual_str}) at coordinates "
            f"({lat}, {lng} via {coord_mode}). Observed weather recorded wind speed of {wind} km/h "
            f"(threshold: {shipment.wind_threshold_kmh} km/h) and wave height of {waves} m "
            f"(threshold: {shipment.wave_threshold_m} m), with precipitation at {precip} mm. "
            f"Because severe weather thresholds were breached and force majeure waiver is "
            f"{'enabled' if shipment.weather_penalty_waived else 'disabled'}, the deterministic rule engine classified this "
            f"event as WEATHER_FORCE_MAJEURE with a penalty of INR {penalty_amount:,.2f}."
        )

    if verdict_type == VerdictType.NEGLIGENCE:
        return (
            f"Shipment {shipment.shipment_code} recorded a {delay_minutes}-minute delay ({hours_delayed} billed hour(s)) "
            f"on stage '{stage.stage_name}' (Expected SLA: {expected_str}; Actual/Eval: {actual_str}) at coordinates "
            f"({lat}, {lng} via {coord_mode}). Weather conditions remained within safe contractual bounds "
            f"(wind {wind} km/h vs. {shipment.wind_threshold_kmh} km/h limit; wave height {waves} m vs. "
            f"{shipment.wave_threshold_m} m limit; precipitation {precip} mm). "
            f"Under the custody rule, fault is attributed to the active custodian for {hours_delayed} hour(s) at "
            f"INR {Decimal(str(shipment.penalty_rate_per_hr)):,.2f}/hr, resulting in a deterministic NEGLIGENCE penalty of "
            f"INR {penalty_amount:,.2f}."
        )

    return (
        f"Shipment {shipment.shipment_code} had a {delay_minutes}-minute delay on stage '{stage.stage_name}' "
        f"(Expected SLA: {expected_str}; Actual/Eval: {actual_str}) at ({lat}, {lng}). "
        f"Live weather telemetry was unavailable for conclusive attribution, so the deterministic engine marked "
        f"the verdict as UNVERIFIED with INR {penalty_amount:,.2f} pending manual evidence review."
    )


async def generate_verdict_explanation(
    shipment: Shipment,
    stage: ShipmentStage,
    delay_minutes: int,
    verdict_type: VerdictType,
    penalty_amount: Decimal,
    weather_evidence: Dict[str, Any],
) -> str:
    """
    Generates a plain-language explanation strictly from the deterministic rule engine output.
    Never modifies verdict_type or penalty_amount. Falls back cleanly if no LLM key is set.
    """
    fallback = _deterministic_explanation(
        shipment=shipment,
        stage=stage,
        delay_minutes=delay_minutes,
        verdict_type=verdict_type,
        penalty_amount=penalty_amount,
        weather_evidence=weather_evidence,
    )

    prompt = (
        "You are a neutral maritime logistics audit narrator for Garud Drishti. "
        "Explain the following deterministic attribution verdict clearly in 3-4 concise sentences "
        "for exporters, importers, logistics carriers, and port authorities. Do NOT change the verdict or penalty.\n"
        f"Shipment Code: {shipment.shipment_code}\n"
        f"Stage: {stage.stage_name} (Sea Leg: {stage.is_sea_leg})\n"
        f"Expected SLA Deadline: {_fmt_dt(stage.expected_deadline)}\n"
        f"Giver Scanned At: {_fmt_dt(stage.giver_confirmed_at)}\n"
        f"Receiver Scanned At: {_fmt_dt(stage.receiver_confirmed_at)}\n"
        f"Delay Minutes: {delay_minutes}\n"
        f"Deterministic Verdict: {verdict_type.value}\n"
        f"Calculated Penalty (INR): {penalty_amount}\n"
        f"Weather Evidence: {weather_evidence}\n"
    )

    if settings.OPENAI_API_KEY:
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.post(
                    "https://api.openai.com/v1/chat/completions",
                    headers={
                        "Authorization": f"Bearer {settings.OPENAI_API_KEY}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": settings.OPENAI_MODEL,
                        "messages": [{"role": "user", "content": prompt}],
                        "temperature": 0.2,
                    },
                )
                if resp.status_code == 200:
                    data = resp.json()
                    content = data["choices"][0]["message"]["content"].strip()
                    if content:
                        return content
        except Exception:
            pass

    if settings.GEMINI_API_KEY:
        try:
            url = (
                f"https://generativelanguage.googleapis.com/v1beta/models/"
                f"{settings.GEMINI_MODEL}:generateContent?key={settings.GEMINI_API_KEY}"
            )
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.post(
                    url,
                    json={"contents": [{"parts": [{"text": prompt}]}]},
                )
                if resp.status_code == 200:
                    data = resp.json()
                    parts = data.get("candidates", [{}])[0].get("content", {}).get("parts", [])
                    if parts and parts[0].get("text"):
                        return parts[0]["text"].strip()
        except Exception:
            pass

    return fallback
