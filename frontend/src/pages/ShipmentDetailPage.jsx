import React, { useCallback, useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import {
  ArrowLeft,
  ShieldCheck,
  AlertTriangle,
  QrCode,
  Activity,
  Link2,
  CheckCircle2,
} from "lucide-react";
import api, { downloadDisputeEvidence, downloadVerdictPdf } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useOfflineSync } from "../hooks/useOfflineSync";
import { useWebSocket } from "../hooks/useWebSocket";
import { cacheShipmentDetail, getCachedShipmentDetail } from "../utils/offlineQueue";
import Navbar from "../components/Navbar";
import ShipmentMap from "../components/ShipmentMap";
import StageTimeline from "../components/StageTimeline";
import QRGeneratorModal from "../components/QRGeneratorModal";
import QRScannerModal from "../components/QRScannerModal";
import VerdictCard from "../components/VerdictCard";
import DisputeModal from "../components/DisputeModal";

export default function ShipmentDetailPage() {
  const { id } = useParams();
  const { user, token } = useAuth();

  const [shipment, setShipment] = useState(null);
  const [loading, setLoading] = useState(true);
  const [chainStatus, setChainStatus] = useState(null);
  const [verifyingChain, setVerifyingChain] = useState(false);
  const [checkingDelays, setCheckingDelays] = useState(false);

  const [showQrModal, setShowQrModal] = useState(false);
  const [scannerStage, setScannerStage] = useState(null);
  const [showScanner, setShowScanner] = useState(false);

  const [disputeVerdict, setDisputeVerdict] = useState(null);
  const [downloadingPdfId, setDownloadingPdfId] = useState(null);
  const [actingVerdictId, setActingVerdictId] = useState(null);
  const [bannerMsg, setBannerMsg] = useState("");

  const loadShipment = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get(`/shipments/${id}`);
      setShipment(res.data);
      await cacheShipmentDetail(res.data);
    } catch {
      const cached = await getCachedShipmentDetail(id);
      if (cached) {
        setShipment(cached);
        setBannerMsg("Showing cached offline shipment dossier from IndexedDB.");
      } else {
        setShipment(null);
      }
    } finally {
      setLoading(false);
    }
  }, [id]);

  const {
    isOfflineSim,
    toggleOffline,
    queuedScans,
    syncing,
    syncMessage,
    setSyncMessage,
    syncOfflineQueue,
    submitScanOrQueue,
  } = useOfflineSync(loadShipment);

  useEffect(() => {
    loadShipment();
  }, [loadShipment]);

  useWebSocket(user?.id, token, (msg) => {
    if (msg.shipment_id === id) {
      loadShipment();
    }
  });

  const handleVerifyChain = async () => {
    setVerifyingChain(true);
    try {
      const res = await api.get(`/shipments/${id}/verify-chain`);
      setChainStatus(res.data);
    } catch (err) {
      setBannerMsg(err?.response?.data?.detail || "Unable to verify ledger integrity.");
    } finally {
      setVerifyingChain(false);
    }
  };

  const handleCheckDelays = async () => {
    setCheckingDelays(true);
    try {
      await api.post(`/shipments/${id}/check-delays`);
      await loadShipment();
      setBannerMsg("Delay & Open-Meteo weather attribution check completed.");
    } catch (err) {
      setBannerMsg(err?.response?.data?.detail || "Attribution check failed.");
    } finally {
      setCheckingDelays(false);
    }
  };

  const handleDownloadPdf = async (verdict) => {
    setDownloadingPdfId(verdict.id);
    try {
      await downloadVerdictPdf(
        verdict.id,
        `Garud_Drishti_${shipment?.shipment_code || "Audit"}_${verdict.id.slice(0, 8)}.pdf`
      );
    } catch (err) {
      setBannerMsg(err?.response?.data?.detail || "Failed to download PDF audit report.");
    } finally {
      setDownloadingPdfId(null);
    }
  };

  const handleDownloadEvidence = async (verdictId, disputeId, filename) => {
    try {
      await downloadDisputeEvidence(verdictId, disputeId, filename);
    } catch (err) {
      setBannerMsg(err?.response?.data?.detail || "Failed to download counter-evidence.");
    }
  };

  const handleAcceptVerdict = async (verdictId) => {
    setActingVerdictId(verdictId);
    try {
      await api.post(`/verdicts/${verdictId}/accept`);
      await loadShipment();
      setBannerMsg("Verdict accepted and marked SETTLED.");
    } catch (err) {
      setBannerMsg(err?.response?.data?.detail || "Failed to settle verdict.");
    } finally {
      setActingVerdictId(null);
    }
  };

  const handleSubmitDispute = async (verdictId, formData) => {
    await api.post(`/verdicts/${verdictId}/dispute`, formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    await loadShipment();
    setBannerMsg("Counter-evidence dispute submitted and verdict marked DISPUTED.");
  };

  if (loading && !shipment) {
    return (
      <div className="min-h-screen bg-[#fafafa] text-[#0a0a0a]">
        <Navbar />
        <div className="max-w-7xl mx-auto px-4 py-12 text-center text-sm text-[#525252]">
          Loading shipment audit dossier...
        </div>
      </div>
    );
  }

  if (!shipment) {
    return (
      <div className="min-h-screen bg-[#fafafa] text-[#0a0a0a]">
        <Navbar />
        <div className="max-w-7xl mx-auto px-4 py-12 text-center">
          <div className="font-serif text-lg font-bold text-[#0a0a0a] mb-2">
            Shipment not found
          </div>
          <Link to="/" className="text-xs font-semibold text-[#0a0a0a] hover:text-[#ff3232] underline">
            Back to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  const activeBanner = bannerMsg || syncMessage;

  return (
    <div className="min-h-screen bg-[#fafafa] text-[#0a0a0a]">
      <Navbar
        isOffline={isOfflineSim}
        onToggleOffline={toggleOffline}
        queuedCount={queuedScans.length}
        onSyncOffline={syncOfflineQueue}
        syncing={syncing}
      />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {activeBanner && (
          <div className="bg-white border border-[#111111] text-[#0a0a0a] rounded-xl px-4 py-3 text-xs font-semibold flex items-center justify-between">
            <span>{activeBanner}</span>
            <button
              type="button"
              onClick={() => {
                setBannerMsg("");
                setSyncMessage("");
              }}
              className="underline hover:text-[#ff3232]"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link
              to="/"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#525252] hover:text-[#0a0a0a] mb-2"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Dashboard
            </Link>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="font-serif text-2xl sm:text-3xl font-bold tracking-tight text-[#0a0a0a]">
                {shipment.shipment_code}
              </h1>
              <span
                className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                  shipment.status === "DELAYED"
                    ? "bg-[#ff3232] text-white"
                    : shipment.status === "COMPLETED"
                    ? "bg-[#0a0a0a] text-white"
                    : "bg-neutral-100 text-[#171717] border border-[#e5e5e5]"
                }`}
              >
                {shipment.status}
              </span>
            </div>
            <p className="text-sm text-[#171717] mt-1">{shipment.cargo_description}</p>
            <p className="text-xs text-[#525252]">
              {shipment.origin_name} &rarr; {shipment.destination_name}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowQrModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white border border-[#e5e5e5] hover:border-[#111111] text-[#0a0a0a] transition"
            >
              <QrCode className="w-4 h-4" />
              View Signed QR
            </button>
            <button
              type="button"
              onClick={() => {
                setScannerStage(null);
                setShowScanner(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#0a0a0a] hover:bg-[#171717] text-white transition"
            >
              <QrCode className="w-4 h-4" />
              Scan Handover QR
            </button>
            <button
              type="button"
              onClick={handleCheckDelays}
              disabled={checkingDelays}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#ff3232] hover:bg-[#e02424] text-white disabled:opacity-50 transition"
            >
              <Activity className="w-4 h-4" />
              {checkingDelays ? "Evaluating..." : "Run Attribution Check"}
            </button>
          </div>
        </div>

        {/* Map & Timeline Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 bg-white border border-[#e5e5e5] rounded-2xl p-5">
            <h2 className="font-serif text-base font-bold text-[#0a0a0a] mb-3">
              Route, Offshore Sea Corridor &amp; Handover Pins
            </h2>
            <ShipmentMap stages={shipment.stages || []} ledger={shipment.ledger || []} />
            <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-[#525252]">
              <span className="inline-flex items-center gap-1">
                <span className="w-3 h-1 bg-[#0a0a0a] inline-block" /> Land/Port Leg
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-3 h-1 border-b-2 border-dashed border-[#525252] inline-block" />{" "}
                Offshore Sea Route
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#ff3232] inline-block" /> Delayed Stage
              </span>
            </div>
          </div>

          <div className="lg:col-span-6 bg-white border border-[#e5e5e5] rounded-2xl p-5">
            <h2 className="font-serif text-base font-bold text-[#0a0a0a] mb-3">
              Expected vs. Actual Stage Timeline
            </h2>
            <StageTimeline
              stages={shipment.stages || []}
              onScanStage={(st) => {
                setScannerStage(st);
                setShowScanner(true);
              }}
            />
          </div>
        </div>

        {/* Verdicts & Resolution Panel */}
        <section className="space-y-3">
          <h2 className="font-serif text-lg font-bold text-[#0a0a0a]">
            Deterministic Attribution Verdicts &amp; Audit Certificates (
            {(shipment.verdicts || []).length})
          </h2>
          {(shipment.verdicts || []).length === 0 ? (
            <div className="bg-white border border-[#e5e5e5] rounded-2xl p-6 text-xs text-[#525252]">
              No delay verdicts triggered yet. Click &ldquo;Run Attribution Check&rdquo; to evaluate
              deadlines and weather telemetry.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {(shipment.verdicts || []).map((v) => (
                <VerdictCard
                  key={v.id}
                  verdict={v}
                  onDownloadPdf={handleDownloadPdf}
                  onAccept={handleAcceptVerdict}
                  onOpenDispute={(verd) => setDisputeVerdict(verd)}
                  onDownloadEvidence={handleDownloadEvidence}
                  downloading={downloadingPdfId === v.id}
                  acting={actingVerdictId === v.id}
                />
              ))}
            </div>
          )}
        </section>

        {/* SHA-256 Hash-Chained Ledger Viewer */}
        <section className="bg-white border border-[#e5e5e5] rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2">
              <Link2 className="w-5 h-5 text-[#0a0a0a]" />
              <div>
                <h2 className="font-serif text-base font-bold text-[#0a0a0a]">
                  SHA-256 Hash-Chained Custody Ledger
                </h2>
                <p className="text-xs text-[#525252]">
                  Cryptographically linked two-party handover blocks
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleVerifyChain}
              disabled={verifyingChain}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#0a0a0a] hover:bg-[#171717] text-white disabled:opacity-50 transition"
            >
              <ShieldCheck className="w-4 h-4" />
              {verifyingChain ? "Verifying..." : "Verify Ledger Integrity"}
            </button>
          </div>

          {chainStatus && (
            <div
              className={`mb-4 p-3 rounded-xl text-xs font-semibold border flex items-center gap-2 ${
                chainStatus.is_valid
                  ? "bg-[#0a0a0a] border-[#0a0a0a] text-white"
                  : "bg-[#fff5f5] border-[#ff3232] text-[#0a0a0a]"
              }`}
            >
              {chainStatus.is_valid ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-white" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 text-[#ff3232]" />
              )}
              <span>{chainStatus.message}</span>
            </div>
          )}

          {(shipment.ledger || []).length === 0 ? (
            <div className="text-xs text-[#525252]">No ledger blocks committed yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[#e5e5e5] text-[#525252]">
                    <th className="py-2 pr-3">#</th>
                    <th className="py-2 pr-3">GPS</th>
                    <th className="py-2 pr-3">Previous Hash</th>
                    <th className="py-2 pr-3">Current SHA-256</th>
                    <th className="py-2">Offline Sync</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5] font-mono">
                  {(shipment.ledger || []).map((blk, index) => (
                    <tr key={blk.id}>
                      <td className="py-2.5 pr-3 font-sans font-bold text-[#0a0a0a]">
                        {blk.sequence_number || index + 1}
                      </td>
                      <td className="py-2.5 pr-3 text-[#171717]">
                        {Number(blk.gps_lat).toFixed(4)}, {Number(blk.gps_lng).toFixed(4)}
                      </td>
                      <td className="py-2.5 pr-3 text-[#525252]">
                        {blk.previous_hash === "GENESIS"
                          ? "GENESIS"
                          : `${blk.previous_hash.slice(0, 14)}...`}
                      </td>
                      <td className="py-2.5 pr-3 text-[#0a0a0a] font-semibold">
                        {blk.current_hash.slice(0, 22)}...
                      </td>
                      <td className="py-2.5 font-sans text-[#171717]">
                        {blk.synced_from_offline ? "Queued Sync" : "Live"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      {showQrModal && (
        <QRGeneratorModal shipment={shipment} onClose={() => setShowQrModal(false)} />
      )}

      {showScanner && (
        <QRScannerModal
          shipment={shipment}
          stages={shipment.stages || []}
          defaultStageId={scannerStage?.id || ""}
          forceOffline={isOfflineSim}
          onSubmitScan={submitScanOrQueue}
          onClose={() => {
            setShowScanner(false);
            setScannerStage(null);
          }}
        />
      )}

      {disputeVerdict && (
        <DisputeModal
          verdict={disputeVerdict}
          onSubmitDispute={handleSubmitDispute}
          onClose={() => setDisputeVerdict(null)}
        />
      )}
    </div>
  );
}
