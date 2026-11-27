import React from "react";
import { Clock, CheckCircle2, AlertCircle, Anchor, Truck, QrCode } from "lucide-react";
import { useAuth } from "../context/AuthContext";

function badgeStyle(status) {
  switch (status) {
    case "CONFIRMED":
      return "bg-emerald-100 text-emerald-800 border-emerald-200";
    case "GIVER_SCANNED":
      return "bg-sky-100 text-sky-800 border-sky-200";
    case "LATE":
    case "MISSED":
      return "bg-rose-100 text-rose-800 border-rose-200";
    default:
      return "bg-slate-100 text-slate-700 border-slate-200";
  }
}

export default function StageTimeline({ stages = [], onScanStage }) {
  const { user } = useAuth();

  return (
    <div className="space-y-3">
      {stages.map((st) => {
        const isAssigned =
          user && (user.id === st.giver_id || user.id === st.receiver_id);
        const isDelayed = st.status === "LATE" || st.status === "MISSED";
        const isFinalized = Boolean(st.giver_confirmed_at && st.receiver_confirmed_at);

        return (
          <div
            key={st.id}
            className={`rounded-xl border p-4 transition ${
              isDelayed ? "bg-rose-50/40 border-rose-200" : "bg-white border-slate-200"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-maritime-900 text-white text-xs font-bold flex items-center justify-center">
                  {st.stage_order}
                </span>
                <h4 className="font-semibold text-sm text-slate-900">{st.stage_name}</h4>
                {st.is_sea_leg ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200">
                    <Anchor className="w-3 h-3" /> Sea Leg
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                    <Truck className="w-3 h-3" /> Land / Port
                  </span>
                )}
              </div>

              <span
                className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full border ${badgeStyle(
                  st.status
                )}`}
              >
                {st.status === "CONFIRMED" ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : isDelayed ? (
                  <AlertCircle className="w-3.5 h-3.5" />
                ) : (
                  <Clock className="w-3.5 h-3.5" />
                )}
                {st.status}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-600 mt-2">
              <div>
                <span className="font-medium text-slate-800">Giver:</span>{" "}
                {st.giver_name || st.giver_id}{" "}
                {st.giver_confirmed_at && (
                  <span className="text-emerald-700">
                    ({new Date(st.giver_confirmed_at).toLocaleString()})
                  </span>
                )}
              </div>
              <div>
                <span className="font-medium text-slate-800">Receiver:</span>{" "}
                {st.receiver_name || st.receiver_id}{" "}
                {st.receiver_confirmed_at && (
                  <span className="text-emerald-700">
                    ({new Date(st.receiver_confirmed_at).toLocaleString()})
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-2.5 border-t border-slate-100 text-xs">
              <div className="text-slate-500">
                Expected SLA:{" "}
                <span className="font-medium text-slate-700">
                  {new Date(st.expected_deadline).toLocaleString()}
                </span>
              </div>

              {onScanStage && !isFinalized && (
                <button
                  type="button"
                  onClick={() => onScanStage(st)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                    isAssigned
                      ? "bg-maritime-900 hover:bg-maritime-800 text-white"
                      : "bg-slate-100 hover:bg-slate-200 text-slate-700"
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5" />
                  Scan Handover QR
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
