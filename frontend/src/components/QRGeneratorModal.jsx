import React, { useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { Copy, Check, X, ShieldCheck } from "lucide-react";

export default function QRGeneratorModal({ shipment, onClose }) {
  const [copied, setCopied] = useState(false);

  if (!shipment) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shipment.qr_token);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full mb-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              HMAC-SHA256 Signed Payload
            </div>
            <h3 className="text-lg font-bold text-slate-900">{shipment.shipment_code}</h3>
            <p className="text-xs text-slate-500">
              {shipment.origin_name} &rarr; {shipment.destination_name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex flex-col items-center justify-center bg-slate-50 border border-slate-200 rounded-xl p-5 mb-4">
          <QRCodeCanvas value={shipment.qr_token} size={210} level="M" includeMargin />
          <span className="mt-2.5 text-[11px] text-slate-500 font-medium">
            Scan with phone camera or copy token for desktop simulation
          </span>
        </div>

        <div className="mb-4">
          <label className="block text-xs font-semibold text-slate-600 mb-1">
            Signed QR Token
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={shipment.qr_token}
              className="w-full text-xs font-mono bg-slate-100 border border-slate-200 rounded-lg px-3 py-2 text-slate-700"
            />
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold bg-maritime-900 text-white hover:bg-maritime-800 shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 rounded-xl text-sm font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800"
        >
          Done
        </button>
      </div>
    </div>
  );
}
