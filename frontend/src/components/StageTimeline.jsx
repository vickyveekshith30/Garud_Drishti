import React from "react";
import { Clock, CheckCircle2, AlertCircle, Anchor, Truck, QrCode } from "lucide-react";
import { useAuth } from "../context/AuthContext";

function badgeStyle(status) {
  switch (status) {
    case "CONFIRMED":
      return "bg-[#0a0a0a] text-white border-[#0a0a0a]";
    case "GIVER_SCANNED":
      return "bg-white text-[#0a0a0a] border-[#111111]";
    case "LATE":
    case "MISSED":
      return "bg-[#ff3232] text-white border-[#ff3232]";
    default:
      return "bg-neutral-100 text-[#525252] border-[#e5e5e5]";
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
              isDelayed
                ? "bg-[#fffafa] border-[#ff3232]"
                : "bg-white border-[#e5e5e5] hover:border-[#111111]"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2">
                <span
                  className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center tabular-nums ${
                    isDelayed
                      ? "bg-[#ff3232] text-white"
                      : "bg-[#0a0a0a] text-white"
                  }`}
                >
                  {st.stage_order}
                </span>
                <h4 className="font-semibold text-sm text-[#0a0a0a]">{st.stage_name}</h4>
                {st.is_sea_leg ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-neutral-100 text-[#171717] border border-[#e5e5e5]">
                    <Anchor className="w-3 h-3" /> Sea Leg
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-[#fafafa] text-[#525252] border border-[#e5e5e5]">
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-[#525252] mt-2">
              <div>
                <span className="font-medium text-[#0a0a0a]">Giver:</span>{" "}
                {st.giver_name || st.giver_id}{" "}
                {st.giver_confirmed_at && (
                  <span className="text-[#171717] font-medium tabular-nums">
                    ({new Date(st.giver_confirmed_at).toLocaleString()})
                  </span>
                )}
              </div>
              <div>
                <span className="font-medium text-[#0a0a0a]">Receiver:</span>{" "}
                {st.receiver_name || st.receiver_id}{" "}
                {st.receiver_confirmed_at && (
                  <span className="text-[#171717] font-medium tabular-nums">
                    ({new Date(st.receiver_confirmed_at).toLocaleString()})
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-2.5 border-t border-[#e5e5e5] text-xs">
              <div className="text-[#525252] tabular-nums">
                Expected SLA:{" "}
                <span className="font-medium text-[#0a0a0a]">
                  {new Date(st.expected_deadline).toLocaleString()}
                </span>
              </div>

              {onScanStage && !isFinalized && (
                <button
                  type="button"
                  onClick={() => onScanStage(st)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                    isAssigned
                      ? "bg-[#0a0a0a] hover:bg-[#171717] text-white"
                      : "bg-neutral-100 hover:bg-neutral-200 border border-[#e5e5e5] text-[#171717]"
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
