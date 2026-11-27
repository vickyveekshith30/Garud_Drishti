import os
from datetime import timezone
from decimal import Decimal
from xml.sax.saxutils import escape
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from app.core.config import settings
from app.db.models import ScanLedger, Shipment, ShipmentStage, User, VerdictAndPenalty


def _fmt_ts(dt) -> str:
    if dt is None:
        return "Pending / Not Scanned"
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")


def generate_verdict_pdf(
    verdict: VerdictAndPenalty,
    shipment: Shipment,
    stage: ShipmentStage,
    custodian: User | None,
    ledger_blocks: list[ScanLedger],
    chain_valid: bool,
) -> str:
    pdf_dir = os.path.join(settings.UPLOAD_DIR, "reports")
    os.makedirs(pdf_dir, exist_ok=True)
    file_path = os.path.join(pdf_dir, f"verdict_{verdict.id}.pdf")

    doc = SimpleDocTemplate(
        file_path,
        pagesize=A4,
        rightMargin=16 * mm,
        leftMargin=16 * mm,
        topMargin=16 * mm,
        bottomMargin=16 * mm,
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "GarudTitle",
        parent=styles["Heading1"],
        fontSize=16,
        textColor=colors.HexColor("#0f172a"),
        spaceAfter=4,
    )
    subtitle_style = ParagraphStyle(
        "GarudSub",
        parent=styles["Normal"],
        fontSize=9.5,
        textColor=colors.HexColor("#475569"),
        spaceAfter=12,
    )
    section_style = ParagraphStyle(
        "GarudSection",
        parent=styles["Heading2"],
        fontSize=11.5,
        textColor=colors.HexColor("#0369a1"),
        spaceBefore=10,
        spaceAfter=5,
    )
    body_style = ParagraphStyle(
        "GarudBody",
        parent=styles["Normal"],
        fontSize=9.5,
        leading=13,
        textColor=colors.HexColor("#1e293b"),
    )

    story = []
    story.append(Paragraph("GARUD DRISHTI — DELAY ATTRIBUTION & AUDIT CERTIFICATE", title_style))
    story.append(
        Paragraph(
            f"Shipment Code: <b>{escape(shipment.shipment_code)}</b> | Verdict ID: <b>{escape(str(verdict.id))}</b> | "
            f"Status: <b>{escape(verdict.resolution_status.value)}</b>",
            subtitle_style,
        )
    )

    chain_badge = "VERIFIED INTACT (SHA-256 CHAIN VALID)" if chain_valid else "WARNING: CHAIN MISMATCH DETECTED"
    waiver_note = "Waived (INR 0)" if shipment.weather_penalty_waived else "Not Waived"
    meta_rows = [
        ["Field", "Recorded Value"],
        ["Cargo Description", shipment.cargo_description],
        ["Route", f"{shipment.origin_name} -> {shipment.destination_name}"],
        ["Stage Evaluated", f"#{stage.stage_order}: {stage.stage_name} ({'Sea Leg' if stage.is_sea_leg else 'Land/Port Leg'})"],
        ["Expected SLA Deadline", _fmt_ts(stage.expected_deadline)],
        ["Giver Handover Scan", _fmt_ts(stage.giver_confirmed_at)],
        ["Receiver Handover Scan", _fmt_ts(stage.receiver_confirmed_at)],
        ["Attributed Custodian", f"{custodian.name} ({custodian.role.value})" if custodian else str(verdict.custodian_id)],
        ["Delay Duration", f"{verdict.delay_minutes} minutes"],
        ["Verdict Classification", verdict.verdict_type.value],
        ["Penalty Amount", f"INR {Decimal(str(verdict.penalty_amount)):,.2f}"],
        [
            "Applied Contract Rule",
            f"Wind <= {shipment.wind_threshold_kmh} km/h | Waves <= {shipment.wave_threshold_m} m | "
            f"Rate: INR {shipment.penalty_rate_per_hr}/hr | Weather Waiver: {waiver_note}",
        ],
        ["Ledger Integrity", chain_badge],
    ]
    meta_table = Table(meta_rows, colWidths=[55 * mm, 120 * mm])
    meta_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8.6),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("PADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(meta_table)

    story.append(Paragraph("1. Deterministic Weather & Telemetry Evidence", section_style))
    we = verdict.weather_evidence_json or {}
    story.append(
        Paragraph(
            f"Coordinates: ({escape(str(we.get('latitude')))}, {escape(str(we.get('longitude')))}) "
            f"[{escape(str(we.get('coordinate_mode', 'N/A')))}] | "
            f"Observed: {escape(str(we.get('observed_at_utc', 'N/A')))} | "
            f"Wind Speed: <b>{escape(str(we.get('wind_speed_kmh', 'N/A')))} km/h</b> | "
            f"Wave Height: <b>{escape(str(we.get('wave_height_m', 'N/A')))} m</b> | "
            f"Precipitation: <b>{escape(str(we.get('precipitation_mm', 'N/A')))} mm</b>",
            body_style,
        )
    )

    story.append(Paragraph("2. Plain-Language Audit Narrative", section_style))
    story.append(Paragraph(escape(verdict.llm_explanation or ""), body_style))

    story.append(Paragraph("3. SHA-256 Hash-Chained Custody Ledger", section_style))
    if ledger_blocks:
        ledger_rows = [["#", "Receiver Scan (UTC)", "GPS (Lat, Lng)", "Prev Hash Prefix", "Current Hash Prefix", "Offline"]]
        for blk in ledger_blocks:
            ledger_rows.append(
                [
                    str(blk.sequence_number),
                    _fmt_ts(blk.receiver_scanned_at),
                    f"{blk.gps_lat:.4f}, {blk.gps_lng:.4f}",
                    blk.previous_hash[:12] + ("..." if blk.previous_hash != "GENESIS" else ""),
                    blk.current_hash[:16] + "...",
                    "Yes" if blk.synced_from_offline else "No",
                ]
            )
        l_table = Table(ledger_rows, colWidths=[8 * mm, 42 * mm, 32 * mm, 32 * mm, 46 * mm, 15 * mm])
        l_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1e293b")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 7.6),
                    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
                    ("PADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        story.append(l_table)
    else:
        story.append(Paragraph("No completed handover ledger blocks recorded prior to this evaluation.", body_style))

    story.append(Spacer(1, 8))
    story.append(
        Paragraph(
            "Generated automatically by Garud Drishti Deterministic Attribution & Audit Engine.",
            subtitle_style,
        )
    )

    doc.build(story)
    return f"/api/v1/verdicts/{verdict.id}/pdf"
