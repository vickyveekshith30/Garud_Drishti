import React, { useState } from "react";
import { X, Upload, FileWarning } from "lucide-react";

export default function DisputeModal({ verdict, onSubmitDispute, onClose }) {
  const [reason, setReason] = useState("");
  const [file, setFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  if (!verdict) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!reason.trim()) {
      setError("Please enter a detailed counter-evidence reason.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("reason", reason.trim());
      if (file) {
        formData.append("evidence_file", file);
      }
      await onSubmitDispute(verdict.id, formData);
      onClose();
    } catch (err) {
      setError(err?.response?.data?.detail || "Failed to submit dispute.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-[#111111]">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#fff5f5] border border-[#ff3232]/30 flex items-center justify-center shrink-0">
              <FileWarning className="w-5 h-5 text-[#ff3232]" />
            </div>
            <div>
              <h3 className="font-serif text-lg font-bold text-[#0a0a0a]">
                Dispute Attribution Verdict
              </h3>
              <p className="text-xs text-[#525252] tabular-nums">
                Delay: {verdict.delay_minutes} mins | Penalty: INR{" "}
                {Number(verdict.penalty_amount).toLocaleString("en-IN")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-[#0a0a0a] hover:bg-neutral-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-[#171717] mb-1">
              Counter-Evidence &amp; Justification
            </label>
            <textarea
              rows={4}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Highway NH-66 traffic blockade due to bridge inspection or customs hold documented by port memo..."
              className="w-full rounded-xl border border-[#e5e5e5] focus:border-[#0a0a0a] focus:outline-none p-3 text-sm text-[#0a0a0a]"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#171717] mb-1">
              Supporting Document (PDF / Image / Receipt)
            </label>
            <label className="flex items-center justify-center gap-2 border-2 border-dashed border-neutral-300 hover:border-[#111111] rounded-xl p-3 cursor-pointer text-xs text-[#525252] transition">
              <Upload className="w-4 h-4 text-[#0a0a0a]" />
              <span>{file ? file.name : "Choose counter-evidence file (optional)"}</span>
              <input
                type="file"
                className="hidden"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>

          {error && (
            <div className="text-xs font-medium text-[#0a0a0a] bg-[#fff5f5] border border-[#ff3232] rounded-lg p-2.5">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-neutral-100 hover:bg-neutral-200 border border-[#e5e5e5] text-[#171717]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#ff3232] hover:bg-[#e02424] text-white disabled:opacity-50"
            >
              {submitting ? "Submitting..." : "Submit Dispute"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
