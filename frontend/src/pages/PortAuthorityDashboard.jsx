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
    <div className="min-h-screen bg-slate-50">
      <Navbar
        isOffline={isOfflineSim}
        onToggleOffline={toggleOffline}
        queuedCount={queuedScans.length}
        onSyncOffline={syncOfflineQueue}
        syncing={syncing}
      />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        {syncMessage && (
          <div className="mb-4 bg-sky-50 border border-sky-200 text-sky-900 rounded-xl px-4 py-3 text-xs font-semibold flex items-center justify-between">
            <span>{syncMessage}</span>
            <button type="button" onClick={() => setSyncMessage("")} className="underline">
              Dismiss
            </button>
          </div>
        )}

        {liveAlert && (
          <div className="mb-5 bg-rose-50 border border-rose-300 text-rose-950 rounded-2xl p-4 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <BellRing className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div className="text-xs sm:text-sm">
                <div className="font-bold">
                  Live Telemetry Alert: {liveAlert.shipment_code || liveAlert.event}
                </div>
                <p className="text-rose-800 mt-0.5">
                  {liveAlert.explanation ||
                    `Event ${liveAlert.event} recorded for stage ${liveAlert.stage_id}.`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLiveAlert(null)}
              className="text-xs font-semibold text-rose-700 hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="mb-6">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 px-3 py-1 rounded-full mb-2">
            <Building2 className="w-3.5 h-3.5" />
            Port Gate, Berth &amp; Coastal Corridor Oversight
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
            Port Authority Command View
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Monitor port-linked shipments, execute gate/vessel handovers, and review delay verdicts.
          </p>
        </div>

        {loading ? (
          <div className="text-sm text-slate-500 py-10 text-center">Loading port shipments...</div>
        ) : shipments.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-600">
            No port-linked shipments currently assigned to this port authority.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {shipments.map((s) => (
              <div
                key={s.id}
                className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="font-mono text-xs font-bold text-maritime-900 bg-sky-50 border border-sky-200 px-2.5 py-0.5 rounded-md">
                      {s.shipment_code}
                    </span>
                    <span
                      className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                        s.status === "DELAYED"
                          ? "bg-rose-100 text-rose-800"
                          : "bg-sky-100 text-sky-800"
                      }`}
                    >
                      {s.status}
                    </span>
                  </div>
                  <h3 className="font-bold text-base text-slate-900 mb-1">{s.cargo_description}</h3>
                  <p className="text-xs text-slate-500 mb-4">
                    {s.origin_name} &rarr; {s.destination_name}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => openGateScan(s)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-maritime-900 hover:bg-maritime-800 text-white"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    Gate / Custody Scan
                  </button>

                  <Link
                    to={`/shipments/${s.id}`}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800"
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
