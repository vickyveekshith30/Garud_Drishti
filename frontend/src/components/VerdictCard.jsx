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
      className={`rounded-2xl border p-5 shadow-sm ${
        isNegligence
          ? "bg-white border-rose-200"
          : isWeather
          ? "bg-white border-teal-200"
          : "bg-white border-slate-200"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
        <div className="flex items-center gap-2.5">
          {isWeather ? (
            <div className="w-10 h-10 rounded-xl bg-teal-100 text-teal-700 flex items-center justify-center">
              <CloudRain className="w-5 h-5" />
            </div>
          ) : (
            <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center">
              <ShieldAlert className="w-5 h-5" />
            </div>
          )}
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                  isNegligence
                    ? "bg-rose-100 text-rose-800"
                    : isWeather
                    ? "bg-teal-100 text-teal-800"
                    : "bg-amber-100 text-amber-800"
                }`}
              >
                {verdict.verdict_type}
              </span>
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
                {verdict.resolution_status}
              </span>
            </div>
            <div className="text-xs text-slate-500 mt-1">
              Delay: <strong>{verdict.delay_minutes} mins</strong> &bull; Attributed Custodian:{" "}
              <strong>{verdict.custodian_name || verdict.custodian_id}</strong>
            </div>
          </div>
        </div>

        <div className="text-right">
          <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
            Calculated Penalty
          </div>
          <div
            className={`text-xl font-extrabold ${
              Number(verdict.penalty_amount) > 0 ? "text-rose-700" : "text-emerald-700"
            }`}
          >
            ₹{Number(verdict.penalty_amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 bg-slate-50 border border-slate-200 rounded-xl p-3 mb-3 text-xs">
        <div className="flex items-center gap-1.5">
          <Wind className="w-4 h-4 text-sky-600 shrink-0" />
          <div>
            <div className="text-slate-400 text-[11px]">Wind Speed</div>
            <div className="font-semibold text-slate-800">{we.wind_speed_kmh ?? "N/A"} km/h</div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <Waves className="w-4 h-4 text-teal-600 shrink-0" />
          <div>
            <div className="text-slate-400 text-[11px]">Wave Height</div>
            <div className="font-semibold text-slate-800">{we.wave_height_m ?? "N/A"} m</div>
          </div>
        </div>
        <div>
          <div className="text-slate-400 text-[11px]">Coords ({we.coordinate_mode || "GPS"})</div>
          <div className="font-mono font-semibold text-slate-800 text-[11px]">
            {we.latitude ?? "-"}, {we.longitude ?? "-"}
          </div>
        </div>
      </div>

      <p className="text-sm text-slate-700 leading-relaxed bg-slate-50/80 border-l-4 border-sky-600 pl-3.5 py-2 rounded-r-lg mb-4">
        {verdict.llm_explanation}
      </p>

      {disputes.length > 0 && (
        <div className="mb-4 space-y-2">
          <div className="text-xs font-bold text-amber-900">
            Submitted Counter-Evidence &amp; Disputes ({disputes.length})
          </div>
          {disputes.map((d) => (
            <div
              key={d.id}
              className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-950"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <span className="font-bold">
                  Raised by: {d.raised_by_name || d.raised_by_id}
                </span>
                <span className="text-[11px] text-amber-700">
                  {new Date(d.created_at).toLocaleString()}
                </span>
              </div>
              <p className="text-amber-900 leading-relaxed">{d.reason}</p>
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
                  className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-sky-800 hover:underline"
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
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-maritime-900 hover:bg-maritime-800 text-white disabled:opacity-50"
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
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50"
            >
              <CheckCircle className="w-3.5 h-3.5" />
              Accept &amp; Settle
            </button>

            <button
              type="button"
              onClick={() => onOpenDispute(verdict)}
              disabled={acting}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 disabled:opacity-50"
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
