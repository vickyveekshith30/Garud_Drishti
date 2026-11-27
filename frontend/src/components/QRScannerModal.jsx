import React, { useCallback, useEffect, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";
import { Camera, MapPin, RefreshCw, X, CheckCircle2, AlertTriangle } from "lucide-react";

let cameraLifecycleChain = Promise.resolve();

function pickDefaultStageId(stages, defaultStageId) {
  if (defaultStageId) return defaultStageId;
  const firstPending = stages.find(
    (s) => !(s.giver_confirmed_at && s.receiver_confirmed_at)
  );
  return firstPending?.id || stages[0]?.id || "";
}

export default function QRScannerModal({
  shipment,
  stages = [],
  defaultStageId = "",
  forceOffline = false,
  onSubmitScan,
  onClose,
}) {
  const [selectedStageId, setSelectedStageId] = useState(() =>
    pickDefaultStageId(stages, defaultStageId)
  );
  const [qrToken, setQrToken] = useState("");
  const [gpsLat, setGpsLat] = useState(12.9255);
  const [gpsLng, setGpsLng] = useState(74.8058);
  const [gpsStatus, setGpsStatus] = useState("Acquiring GPS...");
  const [cameraStopped, setCameraStopped] = useState(false);
  const [cameraSession, setCameraSession] = useState(0);
  const [cameraError, setCameraError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const scannerRef = useRef(null);
  const lastDecodedRef = useRef("");
  const autoSubmittedRef = useRef(false);
  const isMountedRef = useRef(true);
  const latestPayloadRef = useRef({
    selectedStageId,
    gpsLat,
    gpsLng,
    forceOffline,
    onSubmitScan,
  });
  const readerContainerId = "garud-qr-reader-container";

  latestPayloadRef.current = {
    selectedStageId,
    gpsLat,
    gpsLng,
    forceOffline,
    onSubmitScan,
  };

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (defaultStageId) {
      setSelectedStageId(defaultStageId);
    } else if (stages.length && !selectedStageId) {
      setSelectedStageId(pickDefaultStageId(stages, ""));
    }
  }, [defaultStageId, stages, selectedStageId]);

  useEffect(() => {
    const activeStage = stages.find((s) => s.id === selectedStageId);
    const fallbackLat = activeStage ? activeStage.dest_lat : 12.9255;
    const fallbackLng = activeStage ? activeStage.dest_lng : 74.8058;

    if (!navigator.geolocation) {
      setGpsLat(fallbackLat);
      setGpsLng(fallbackLng);
      setGpsStatus("Geolocation unavailable; using stage coordinates");
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!isMountedRef.current) return;
        setGpsLat(Number(pos.coords.latitude.toFixed(6)));
        setGpsLng(Number(pos.coords.longitude.toFixed(6)));
        setGpsStatus(`Live GPS locked (±${Math.round(pos.coords.accuracy || 15)}m)`);
      },
      () => {
        if (!isMountedRef.current) return;
        setGpsLat(fallbackLat);
        setGpsLng(fallbackLng);
        setGpsStatus("GPS prompt skipped; using stage coordinates");
      },
      { enableHighAccuracy: true, timeout: 5000 }
    );
  }, [selectedStageId, stages]);

  const submitScan = useCallback(async (tokenOverride = null, preserveFeedback = false) => {
    const {
      selectedStageId: stageId,
      gpsLat: lat,
      gpsLng: lng,
      forceOffline: offlineFlag,
      onSubmitScan: submitHandler,
    } = latestPayloadRef.current;

    const cleanToken = (tokenOverride ?? qrToken).trim();
    if (!stageId || !cleanToken) {
      if (isMountedRef.current) {
        setFeedback({
          type: "error",
          text: "Point a valid shipment QR code into the camera frame to scan.",
        });
      }
      return;
    }

    if (isMountedRef.current) {
      setSubmitting(true);
      if (!preserveFeedback) setFeedback(null);
    }

    try {
      const result = await submitHandler({
        qr_token: cleanToken,
        stage_id: stageId,
        gps_lat: Number(lat),
        gps_lng: Number(lng),
        scanned_at: new Date().toISOString(),
        synced_from_offline: offlineFlag || !navigator.onLine,
      });
      if (isMountedRef.current) {
        setFeedback({
          type: "success",
          text: result?.message || "Handover scan processed.",
        });
      }
    } catch (err) {
      autoSubmittedRef.current = false;
      const detail =
        err?.response?.data?.detail || err?.message || "Failed to process scan.";
      if (isMountedRef.current) {
        setFeedback({ type: "error", text: detail });
      }
    } finally {
      if (isMountedRef.current) {
        setSubmitting(false);
      }
    }
  }, [qrToken]);

  const submitScanRef = useRef(submitScan);
  submitScanRef.current = submitScan;

  useEffect(() => {
    let cancelled = false;
    let instance = null;

    async function stopAndClear() {
      const active = instance || scannerRef.current;
      if (active) {
        try {
          if (active.isScanning) {
            await active.stop();
          }
        } catch { }
        try {
          active.clear();
        } catch { }
      }
      const container = document.getElementById(readerContainerId);
      if (container) {
        container.innerHTML = "";
      }
      if (scannerRef.current === active) {
        scannerRef.current = null;
      }
      instance = null;
    }

    async function startCamera() {
      if (cancelled) return;
      await stopAndClear();
      if (cancelled || !document.getElementById(readerContainerId)) return;

      if (isMountedRef.current) {
        setCameraError("");
        setCameraStopped(false);
      }
      lastDecodedRef.current = "";
      autoSubmittedRef.current = false;

      try {
        instance = new Html5Qrcode(readerContainerId);
        scannerRef.current = instance;
        await instance.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          async (decodedText) => {
            const cleanDecoded = (decodedText || "").trim();
            if (
              cancelled ||
              !cleanDecoded ||
              autoSubmittedRef.current ||
              lastDecodedRef.current === cleanDecoded
            ) {
              return;
            }
            lastDecodedRef.current = cleanDecoded;
            autoSubmittedRef.current = true;

            if (isMountedRef.current) {
              setQrToken(cleanDecoded);
              setFeedback({
                type: "success",
                text: "QR code captured — submitting handover scan automatically...",
              });
            }

            await stopAndClear();
            if (cancelled || !isMountedRef.current) return;
            setCameraStopped(true);
            await submitScanRef.current(cleanDecoded, true);
          },
          () => { }
        );
        if (cancelled) {
          await stopAndClear();
        }
      } catch {
        await stopAndClear();
        if (!cancelled && isMountedRef.current) {
          setCameraStopped(true);
          setCameraError(
            "Camera unavailable or permission denied. Allow camera access (HTTPS or localhost) to scan the QR code."
          );
        }
      }
    }

    cameraLifecycleChain = cameraLifecycleChain
      .then(() => startCamera())
      .catch(() => { });

    return () => {
      cancelled = true;
      cameraLifecycleChain = cameraLifecycleChain
        .then(() => stopAndClear())
        .catch(() => { });
    };
  }, [cameraSession]);

  const handleRestartCamera = () => {
    setFeedback(null);
    setCameraError("");
    setQrToken("");
    setCameraStopped(false);
    setCameraSession((prev) => prev + 1);
  };

  const handleConfirm = async (e) => {
    e.preventDefault();
    await submitScan();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-[#111111] max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <h3 className="font-serif text-xl font-bold text-[#0a0a0a]">
              Two-Party Handover QR Scanner
            </h3>
            <p className="text-xs text-[#525252]">
              {shipment
                ? `${shipment.shipment_code} — ${shipment.cargo_description}`
                : "Scan shipment QR using phone camera"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-[#0a0a0a] hover:bg-neutral-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-neutral-100 border border-[#e5e5e5] text-[#0a0a0a] text-xs font-semibold mb-4">
          <Camera className="w-4 h-4 text-[#ff3232]" />
          Phone Camera Scanner
        </div>

        <div className="mb-4">
          {!cameraStopped && (
            <>
              <div
                id={readerContainerId}
                className="w-full rounded-xl overflow-hidden border border-[#111111] bg-[#0a0a0a] min-h-[220px]"
              />
              <p className="mt-1.5 text-[11px] text-[#525252] text-center">
                Align signed QR inside the capture box — scan submits automatically upon detection.
              </p>
            </>
          )}
          {cameraError && (
            <p className="mt-2 text-xs text-[#0a0a0a] bg-[#fff5f5] border border-[#ff3232] rounded-lg p-2.5">
              {cameraError}
            </p>
          )}
        </div>

        <form onSubmit={handleConfirm} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-[#171717] mb-1">
              Handover Stage
            </label>
            <select
              value={selectedStageId}
              onChange={(e) => setSelectedStageId(e.target.value)}
              className="w-full rounded-xl border border-[#e5e5e5] focus:border-[#0a0a0a] focus:outline-none px-3 py-2 text-sm bg-white text-[#0a0a0a]"
            >
              {stages.map((st) => (
                <option key={st.id} value={st.id}>
                  #{st.stage_order} — {st.stage_name} ({st.status})
                </option>
              ))}
            </select>
          </div>

          <div className="bg-[#fafafa] border border-[#e5e5e5] rounded-xl p-3">
            <div className="flex items-center justify-between text-xs font-semibold text-[#171717] mb-2">
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-[#0a0a0a]" />
                GPS Coordinates
              </span>
              <span className="text-[11px] font-normal text-[#525252]">{gpsStatus}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-[#525252] mb-0.5">Latitude</label>
                <input
                  type="number"
                  step="any"
                  value={gpsLat}
                  onChange={(e) => setGpsLat(e.target.value)}
                  className="w-full rounded-lg border border-[#e5e5e5] focus:border-[#0a0a0a] focus:outline-none px-2.5 py-1.5 text-xs bg-white text-[#0a0a0a] tabular-nums"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#525252] mb-0.5">Longitude</label>
                <input
                  type="number"
                  step="any"
                  value={gpsLng}
                  onChange={(e) => setGpsLng(e.target.value)}
                  className="w-full rounded-lg border border-[#e5e5e5] focus:border-[#0a0a0a] focus:outline-none px-2.5 py-1.5 text-xs bg-white text-[#0a0a0a] tabular-nums"
                  required
                />
              </div>
            </div>
          </div>

          {feedback && (
            <div
              className={`flex items-start gap-2 p-3 rounded-xl text-xs font-medium border ${
                feedback.type === "success"
                  ? "bg-[#0a0a0a] border-[#0a0a0a] text-white"
                  : "bg-[#fff5f5] border-[#ff3232] text-[#0a0a0a]"
              }`}
            >
              {feedback.type === "success" ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-white" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#ff3232]" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            {cameraStopped && !submitting && (
              <button
                type="button"
                onClick={handleRestartCamera}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[#ff3232] hover:bg-[#e02424] text-white"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {cameraError ? "Retry Camera" : "Scan Again"}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-white hover:bg-neutral-100 border border-[#e5e5e5] text-[#0a0a0a]"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={submitting || !qrToken}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#0a0a0a] hover:bg-[#171717] text-white disabled:opacity-50"
            >
              {submitting
                ? "Submitting..."
                : forceOffline || !navigator.onLine
                  ? "Queue Offline Scan"
                  : "Confirm Handover Scan"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}