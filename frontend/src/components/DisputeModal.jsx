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
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <FileWarning className="w-5 h-5 text-amber-600" />
            <div>
              <h3 className="text-base font-bold text-slate-900">Dispute Attribution Verdict</h3>
              <p className="text-xs text-slate-500">
                Delay: {verdict.delay_minutes} mins | Penalty: INR{" "}
                {Number(verdict.penalty_amount).toLocaleString("en-IN")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Counter-Evidence &amp; Justification
            </label>
            <textarea
              rows={4}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Highway NH-66 traffic blockade due to bridge inspection or customs hold documented by port memo..."
              className="w-full rounded-xl border border-slate-300 p-3 text-sm"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Supporting Document (PDF / Image / Receipt)
            </label>
            <label className="flex items-center justify-center gap-2 border-2 border-dashed border-slate-300 hover:border-sky-500 rounded-xl p-3 cursor-pointer text-xs text-slate-600">
              <Upload className="w-4 h-4 text-sky-600" />
              <span>{file ? file.name : "Choose counter-evidence file (optional)"}</span>
              <input
                type="file"
                className="hidden"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>

          {error && (
            <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2.5">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white disabled:opacity-50"
            >
              {submitting ? "Submitting..." : "Submit Dispute"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
