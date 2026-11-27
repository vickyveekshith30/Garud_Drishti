import React from "react";
import {
  ShieldAlert,
  CloudRain,
  FileDown,
  CheckCircle,
  Scale,
  Wind,
  Waves,
  Paperclip,
} from "lucide-react";

export default function VerdictCard({
  verdict,
  onDownloadPdf,
  onAccept,
  onOpenDispute,
  onDownloadEvidence,
  downloading = false,
  acting = false,
}) {
  const isWeather = verdict.verdict_type === "WEATHER_FORCE_MAJEURE";
  const isNegligence = verdict.verdict_type === "NEGLIGENCE";
  const we = verdict.weather_evidence_json || {};
  const disputes = verdict.disputes || [];

  return (
    <div
      className={`rounded-2xl border p-5 shadow-sm bg-white ${
        isNegligence
          ? "border-[#ff3232]"
          : isWeather
          ? "border-[#111111]"
          : "border-[#e5e5e5]"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
        <div className="flex items-center gap-2.5">
          {isWeather ? (
            <div className="w-10 h-10 rounded-xl bg-[#0a0a0a] text-white flex items-center justify-center">
              <CloudRain className="w-5 h-5" />
            </div>
          ) : isNegligence ? (
            <div className="w-10 h-10 rounded-xl bg-[#ff3232] text-white flex items-center justify-center">
              <ShieldAlert className="w-5 h-5" />
            </div>
          ) : (
            <div className="w-10 h-10 rounded-xl bg-neutral-100 border border-[#e5e5e5] text-[#0a0a0a] flex items-center justify-center">
              <ShieldAlert className="w-5 h-5" />
            </div>
          )}
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                  isNegligence
                    ? "bg-[#ff3232] text-white"
                    : isWeather
                    ? "bg-[#0a0a0a] text-white"
                    : "bg-neutral-100 text-[#171717] border border-[#e5e5e5]"
                }`}
              >
                {verdict.verdict_type}
              </span>
              <span
                className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${
                  verdict.resolution_status === "DISPUTED"
                    ? "bg-[#fff5f5] text-[#0a0a0a] border-[#ff3232]"
                    : verdict.resolution_status === "SETTLED"
                    ? "bg-[#0a0a0a] text-white border-[#0a0a0a]"
                    : "bg-neutral-100 text-[#171717] border-[#e5e5e5]"
                }`}
              >
                {verdict.resolution_status}
              </span>
            </div>
            <div className="text-xs text-[#525252] mt-1 tabular-nums">
              Delay: <strong className="text-[#0a0a0a]">{verdict.delay_minutes} mins</strong> &bull;{" "}
              Attributed Custodian:{" "}
              <strong className="text-[#0a0a0a]">
                {verdict.custodian_name || verdict.custodian_id}
              </strong>
            </div>
          </div>
        </div>

        <div className="text-right">
          <div className="text-[11px] uppercase tracking-wider text-[#525252] font-semibold">
            Calculated Penalty
          </div>
          <div
            className={`text-xl font-extrabold tabular-nums ${
              Number(verdict.penalty_amount) > 0 ? "text-[#ff3232]" : "text-[#0a0a0a]"
            }`}
          >
            ₹{Number(verdict.penalty_amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 bg-[#fafafa] border border-[#e5e5e5] rounded-xl p-3 mb-3 text-xs tabular-nums">
        <div className="flex items-center gap-1.5">
          <Wind className="w-4 h-4 text-[#0a0a0a] shrink-0" />
          <div>
            <div className="text-[#525252] text-[11px]">Wind Speed</div>
            <div className="font-semibold text-[#0a0a0a]">{we.wind_speed_kmh ?? "N/A"} km/h</div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <Waves className="w-4 h-4 text-[#0a0a0a] shrink-0" />
          <div>
            <div className="text-[#525252] text-[11px]">Wave Height</div>
            <div className="font-semibold text-[#0a0a0a]">{we.wave_height_m ?? "N/A"} m</div>
          </div>
        </div>
        <div>
          <div className="text-[#525252] text-[11px]">Coords ({we.coordinate_mode || "GPS"})</div>
          <div className="font-mono font-semibold text-[#0a0a0a] text-[11px]">
            {we.latitude ?? "-"}, {we.longitude ?? "-"}
          </div>
        </div>
      </div>

      <p
        className={`text-sm text-[#171717] leading-relaxed bg-[#fafafa] border-l-4 pl-3.5 py-2 rounded-r-lg mb-4 ${
          isNegligence ? "border-[#ff3232]" : "border-[#0a0a0a]"
        }`}
      >
        {verdict.llm_explanation}
      </p>

      {disputes.length > 0 && (
        <div className="mb-4 space-y-2">
          <div className="text-xs font-bold text-[#0a0a0a] flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#ff3232] inline-block" />
            Submitted Counter-Evidence &amp; Disputes ({disputes.length})
          </div>
          {disputes.map((d) => (
            <div
              key={d.id}
              className="rounded-xl bg-[#fafafa] border border-[#111111] p-3 text-xs text-[#0a0a0a]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <span className="font-bold">
                  Raised by: {d.raised_by_name || d.raised_by_id}
                </span>
                <span className="text-[11px] text-[#525252] tabular-nums">
                  {new Date(d.created_at).toLocaleString()}
                </span>
              </div>
              <p className="text-[#171717] leading-relaxed">{d.reason}</p>
              {d.evidence_file_url && onDownloadEvidence && (
                <button
                  type="button"
                  onClick={() =>
                    onDownloadEvidence(
                      verdict.id,
                      d.id,
                      d.evidence_file_url.split("/").pop() || "dispute_evidence"
                    )
                  }
                  className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[#0a0a0a] underline hover:text-[#ff3232]"
                >
                  <Paperclip className="w-3.5 h-3.5" />
                  Download Counter-Evidence ({d.evidence_file_url.split("/").pop()})
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onDownloadPdf(verdict)}
          disabled={downloading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#0a0a0a] hover:bg-[#171717] text-white disabled:opacity-50"
        >
          <FileDown className="w-3.5 h-3.5" />
          {downloading ? "Generating PDF..." : "Download PDF Report"}
        </button>

        {verdict.resolution_status === "PENDING" && (
          <>
            <button
              type="button"
              onClick={() => onAccept(verdict.id)}
              disabled={acting}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white hover:bg-neutral-100 text-[#0a0a0a] border border-[#111111] disabled:opacity-50"
            >
              <CheckCircle className="w-3.5 h-3.5" />
              Accept &amp; Settle
            </button>

            <button
              type="button"
              onClick={() => onOpenDispute(verdict)}
              disabled={acting}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#ff3232] hover:bg-[#e02424] text-white disabled:opacity-50"
            >
              <Scale className="w-3.5 h-3.5" />
              Dispute with Evidence
            </button>
          </>
        )}
      </div>
    </div>
  );
}
