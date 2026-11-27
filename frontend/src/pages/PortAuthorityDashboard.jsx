import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Building2, BellRing, QrCode, ArrowUpRight } from "lucide-react";
import api from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useOfflineSync } from "../hooks/useOfflineSync";
import { useWebSocket } from "../hooks/useWebSocket";
import {
  cacheShipmentDetail,
  cacheShipmentList,
  getCachedShipmentDetail,
  getCachedShipmentList,
} from "../utils/offlineQueue";
import Navbar from "../components/Navbar";
import QRScannerModal from "../components/QRScannerModal";

export default function PortAuthorityDashboard() {
  const { user, token } = useAuth();
  const [shipments, setShipments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [liveAlert, setLiveAlert] = useState(null);
  const [scanShipment, setScanShipment] = useState(null);
  const [scanStages, setScanStages] = useState([]);

  const loadShipments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get("/shipments");
      const list = res.data || [];
      setShipments(list);
      await cacheShipmentList("port_shipments", list);
    } catch {
      const cached = await getCachedShipmentList("port_shipments");
      setShipments(cached);
    } finally {
      setLoading(false);
    }
  }, []);

  const {
    isOfflineSim,
    toggleOffline,
    queuedScans,
    syncing,
    syncMessage,
    setSyncMessage,
    syncOfflineQueue,
    submitScanOrQueue,
  } = useOfflineSync(loadShipments);

  useEffect(() => {
    loadShipments();
  }, [loadShipments]);

  useWebSocket(user?.id, token, (data) => {
    if (data.event === "DELAY_VERDICT_ISSUED" || data.event === "HANDSHAKE_UPDATED") {
      setLiveAlert(data);
      loadShipments();
    }
  });

  const openGateScan = async (s) => {
    if (isOfflineSim || !navigator.onLine) {
      const cached = await getCachedShipmentDetail(s.id);
      setScanStages(cached?.stages || []);
      setScanShipment(s);
      return;
    }
    try {
      const det = await api.get(`/shipments/${s.id}`);
      if (det.data) {
        await cacheShipmentDetail(det.data);
        setScanStages(det.data.stages || []);
      }
    } catch {
      const cached = await getCachedShipmentDetail(s.id);
      setScanStages(cached?.stages || []);
    }
    setScanShipment(s);
  };

  return (
    <div className="min-h-screen bg-[#fafafa] text-[#0a0a0a]">
      <Navbar
        isOffline={isOfflineSim}
        onToggleOffline={toggleOffline}
        queuedCount={queuedScans.length}
        onSyncOffline={syncOfflineQueue}
        syncing={syncing}
      />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        {syncMessage && (
          <div className="mb-4 bg-white border border-[#111111] text-[#0a0a0a] rounded-xl px-4 py-3 text-xs font-semibold flex items-center justify-between">
            <span>{syncMessage}</span>
            <button
              type="button"
              onClick={() => setSyncMessage("")}
              className="underline hover:text-[#ff3232]"
            >
              Dismiss
            </button>
          </div>
        )}

        {liveAlert && (
          <div className="mb-5 bg-white border-2 border-[#ff3232] text-[#0a0a0a] rounded-2xl p-4 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <BellRing className="w-5 h-5 text-[#ff3232] shrink-0 mt-0.5" />
              <div className="text-xs sm:text-sm">
                <div className="font-bold">
                  Live Telemetry Alert: {liveAlert.shipment_code || liveAlert.event}
                </div>
                <p className="text-[#525252] mt-0.5">
                  {liveAlert.explanation ||
                    `Event ${liveAlert.event} recorded for stage ${liveAlert.stage_id}.`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLiveAlert(null)}
              className="text-xs font-semibold text-[#0a0a0a] hover:text-[#ff3232] underline"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="mb-6">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0a0a0a] bg-white border border-[#111111] px-3 py-1 rounded-full mb-2.5">
            <Building2 className="w-3.5 h-3.5 text-[#ff3232]" />
            Port Gate, Berth &amp; Coastal Corridor Oversight
          </div>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold tracking-tight text-[#0a0a0a]">
            Port Authority Command View
          </h1>
          <p className="text-xs sm:text-sm text-[#525252] mt-1">
            Monitor port-linked shipments, execute gate/vessel handovers, and review delay verdicts.
          </p>
        </div>

        {loading ? (
          <div className="text-sm text-[#525252] py-10 text-center">Loading port shipments...</div>
        ) : shipments.length === 0 ? (
          <div className="bg-white border border-[#e5e5e5] rounded-2xl p-8 text-center text-sm text-[#525252]">
            No port-linked shipments currently assigned to this port authority.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {shipments.map((s) => (
              <div
                key={s.id}
                className="bg-white border border-[#e5e5e5] hover:border-[#111111] transition rounded-2xl p-5 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="font-mono text-xs font-bold text-[#0a0a0a] bg-[#fafafa] border border-[#e5e5e5] px-2.5 py-0.5 rounded-md">
                      {s.shipment_code}
                    </span>
                    <span
                      className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                        s.status === "DELAYED"
                          ? "bg-[#ff3232] text-white"
                          : s.status === "COMPLETED"
                          ? "bg-[#0a0a0a] text-white"
                          : "bg-neutral-100 text-[#171717] border border-[#e5e5e5]"
                      }`}
                    >
                      {s.status}
                    </span>
                  </div>
                  <h3 className="font-bold text-base text-[#0a0a0a] mb-1">{s.cargo_description}</h3>
                  <p className="text-xs text-[#525252] mb-4">
                    {s.origin_name} &rarr; {s.destination_name}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#e5e5e5]">
                  <button
                    type="button"
                    onClick={() => openGateScan(s)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#0a0a0a] hover:bg-[#171717] text-white transition"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    Gate / Custody Scan
                  </button>

                  <Link
                    to={`/shipments/${s.id}`}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold bg-white hover:bg-neutral-100 border border-[#e5e5e5] hover:border-[#111111] text-[#0a0a0a] transition"
                  >
                    <span>Inspect</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {scanShipment && (
        <QRScannerModal
          shipment={scanShipment}
          stages={scanStages}
          forceOffline={isOfflineSim}
          onSubmitScan={submitScanOrQueue}
          onClose={() => setScanShipment(null)}
        />
      )}
    </div>
  );
}
