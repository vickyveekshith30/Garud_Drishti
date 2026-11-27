import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, QrCode, ArrowUpRight, Ship, Package, X, Trash2, BellRing } from "lucide-react";
import api from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useWebSocket } from "../hooks/useWebSocket";
import Navbar from "../components/Navbar";
import QRGeneratorModal from "../components/QRGeneratorModal";

function toLocalInputValue(hoursAhead) {
  const d = new Date(Date.now() + hoursAhead * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function ExporterImporterDashboard() {
  const { user, token } = useAuth();
  const [direction, setDirection] = useState("dispatched"); // 'dispatched' | 'incoming'
  const [shipments, setShipments] = useState([]);
  const [stakeholders, setStakeholders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [qrShipment, setQrShipment] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [liveAlert, setLiveAlert] = useState(null);

  // Create shipment state
  const [shipmentCode, setShipmentCode] = useState("");
  const [cargoDesc, setCargoDesc] = useState("");
  const [originName, setOriginName] = useState("Mangalore Industrial Hub");
  const [destinationName, setDestinationName] = useState("Mumbai Coastal Port");
  const [importerId, setImporterId] = useState("");
  const [windThreshold, setWindThreshold] = useState(45.0);
  const [waveThreshold, setWaveThreshold] = useState(2.5);
  const [penaltyRate, setPenaltyRate] = useState(2500);
  const [weatherWaived, setWeatherWaived] = useState(true);
  const [stages, setStages] = useState([]);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");

  const importersList = useMemo(
    () => stakeholders.filter((u) => u.role === "EXPORTER_IMPORTER" && u.id !== user?.id),
    [stakeholders, user?.id]
  );

  function buildDefaultStages(uList) {
    const imp = uList.find((u) => u.role === "EXPORTER_IMPORTER" && u.id !== user?.id);
    const log = uList.find((u) => u.role === "LOGISTICS");
    const prt = uList.find((u) => u.role === "PORT_AUTHORITY");
    const logId = log?.id || uList[0]?.id || user?.id || "";
    const prtId = prt?.id || uList[0]?.id || user?.id || "";
    const impVal = imp?.id || uList.find((u) => u.id !== user?.id)?.id || "";

    return [
      {
        stage_name: "Factory Gate to Transporter",
        is_sea_leg: false,
        origin_lat: 12.9141,
        origin_lng: 74.856,
        dest_lat: 12.9279,
        dest_lng: 74.812,
        giver_id: user?.id || "",
        receiver_id: logId,
        expected_deadline: toLocalInputValue(4),
      },
      {
        stage_name: "Highway Transit to New Mangalore Port",
        is_sea_leg: false,
        origin_lat: 12.9279,
        origin_lng: 74.812,
        dest_lat: 12.9255,
        dest_lng: 74.8058,
        giver_id: logId,
        receiver_id: prtId,
        expected_deadline: toLocalInputValue(8),
      },
      {
        stage_name: "Coastal Sea Transit to Destination",
        is_sea_leg: true,
        origin_lat: 12.9255,
        origin_lng: 74.8058,
        dest_lat: 18.949,
        dest_lng: 72.951,
        giver_id: prtId,
        receiver_id: impVal || logId,
        expected_deadline: toLocalInputValue(36),
      },
    ];
  }

  async function loadData() {
    setLoading(true);
    try {
      const [shipRes, usersRes] = await Promise.all([
        api.get("/shipments", { params: { direction } }),
        api.get("/auth/stakeholders"),
      ]);
      setShipments(shipRes.data || []);
      const uList = usersRes.data || [];
      setStakeholders(uList);

      const imp = uList.find((u) => u.role === "EXPORTER_IMPORTER" && u.id !== user?.id);
      if (imp && !importerId) setImporterId(imp.id);
      if (!stages.length && uList.length) {
        setStages(buildDefaultStages(uList));
      }
    } catch {
      setShipments([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [direction]);

  useWebSocket(user?.id, token, (data) => {
    if (
      data.event === "DELAY_VERDICT_ISSUED" ||
      data.event === "HANDSHAKE_UPDATED" ||
      data.event === "VERDICT_SETTLED" ||
      data.event === "VERDICT_DISPUTED"
    ) {
      setLiveAlert(data);
      loadData();
    }
  });

  const updateStage = (idx, field, value) => {
    setStages((prev) =>
      prev.map((st, i) => (i === idx ? { ...st, [field]: value } : st))
    );
  };

  const addStage = () => {
    const prev = stages[stages.length - 1];
    const fallbackReceiver = stakeholders.find((u) => u.id !== (prev?.receiver_id || user?.id))?.id || "";
    setStages((curr) => [
      ...curr,
      {
        stage_name: `Transit Stage #${curr.length + 1}`,
        is_sea_leg: false,
        origin_lat: prev ? Number(prev.dest_lat) : 12.9255,
        origin_lng: prev ? Number(prev.dest_lng) : 74.8058,
        dest_lat: 18.949,
        dest_lng: 72.951,
        giver_id: prev ? prev.receiver_id : user?.id || "",
        receiver_id: importerId || fallbackReceiver,
        expected_deadline: toLocalInputValue(12 * (curr.length + 1)),
      },
    ]);
  };

  const removeStage = (idx) => {
    if (stages.length <= 1) return;
    setStages((curr) => curr.filter((_, i) => i !== idx));
  };

  const handleCreateShipment = async (e) => {
    e.preventDefault();
    setCreating(true);
    setCreateError("");
    try {
      const payload = {
        shipment_code: shipmentCode.trim() || null,
        cargo_description: cargoDesc.trim(),
        origin_name: originName.trim(),
        destination_name: destinationName.trim(),
        importer_id: importerId || null,
        wind_threshold_kmh: Number(windThreshold),
        wave_threshold_m: Number(waveThreshold),
        penalty_rate_per_hr: Number(penaltyRate),
        weather_penalty_waived: Boolean(weatherWaived),
        stages: stages.map((st, idx) => ({
          stage_order: idx + 1,
          stage_name: st.stage_name.trim(),
          is_sea_leg: Boolean(st.is_sea_leg),
          origin_lat: Number(st.origin_lat),
          origin_lng: Number(st.origin_lng),
          dest_lat: Number(st.dest_lat),
          dest_lng: Number(st.dest_lng),
          giver_id: st.giver_id,
          receiver_id: st.receiver_id,
          expected_deadline: new Date(st.expected_deadline).toISOString(),
        })),
      };

      await api.post("/shipments", payload);
      setShowCreate(false);
      setShipmentCode("");
      setCargoDesc("");
      setStages(buildDefaultStages(stakeholders));
      setDirection("dispatched");
      await loadData();
    } catch (err) {
      setCreateError(err?.response?.data?.detail || "Could not create shipment.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#fafafa] text-[#0a0a0a]">
      <Navbar />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        {liveAlert && (
          <div className="mb-5 bg-white border-2 border-[#ff3232] text-[#0a0a0a] rounded-2xl p-4 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <BellRing className="w-5 h-5 text-[#ff3232] shrink-0 mt-0.5" />
              <div className="text-xs sm:text-sm">
                <div className="font-bold">
                  Live Shipment Event: {liveAlert.shipment_code || liveAlert.event}
                </div>
                <p className="text-[#525252] mt-0.5">
                  {liveAlert.explanation || `Update: ${liveAlert.event}`}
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

        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="font-serif text-2xl sm:text-3xl font-bold tracking-tight text-[#0a0a0a]">
              Exporter &amp; Importer Control Console
            </h1>
            <p className="text-xs sm:text-sm text-[#525252] mt-1">
              Issue signed shipment QRs, define weather &amp; penalty clauses, and inspect verdicts.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              if (!stages.length && stakeholders.length) {
                setStages(buildDefaultStages(stakeholders));
              }
              setShowCreate(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold bg-[#0a0a0a] hover:bg-[#171717] text-white shadow-sm transition"
          >
            <Plus className="w-4 h-4 text-[#ff3232]" />
            Create New Shipment
          </button>
        </div>

        <div className="inline-flex bg-white border border-[#e5e5e5] p-1 rounded-xl mb-6">
          <button
            type="button"
            onClick={() => setDirection("dispatched")}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition ${
              direction === "dispatched"
                ? "bg-[#0a0a0a] text-white"
                : "text-[#525252] hover:text-[#0a0a0a]"
            }`}
          >
            Dispatched Exports
          </button>
          <button
            type="button"
            onClick={() => setDirection("incoming")}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition ${
              direction === "incoming"
                ? "bg-[#0a0a0a] text-white"
                : "text-[#525252] hover:text-[#0a0a0a]"
            }`}
          >
            Incoming Imports
          </button>
        </div>

        {loading ? (
          <div className="text-sm text-[#525252] py-10 text-center">Loading shipments...</div>
        ) : shipments.length === 0 ? (
          <div className="bg-white border border-[#e5e5e5] rounded-2xl p-8 text-center">
            <Package className="w-8 h-8 text-neutral-400 mx-auto mb-2" />
            <div className="text-sm font-semibold text-[#171717]">
              No {direction} shipments found for your account yet.
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {shipments.map((s) => (
              <div
                key={s.id}
                className="bg-white border border-[#e5e5e5] rounded-2xl p-5 hover:border-[#111111] transition flex flex-col justify-between"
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
                  <div className="text-xs text-[#525252] mb-3">
                    {s.origin_name} &rarr; {s.destination_name}
                  </div>

                  <div className="flex flex-wrap gap-2 text-[11px] text-[#525252] bg-[#fafafa] border border-[#e5e5e5] rounded-xl p-2.5 mb-4 tabular-nums">
                    <span>Wind Limit: <strong className="text-[#0a0a0a]">{s.wind_threshold_kmh} km/h</strong></span>
                    <span>&bull;</span>
                    <span>Wave Limit: <strong className="text-[#0a0a0a]">{s.wave_threshold_m} m</strong></span>
                    <span>&bull;</span>
                    <span>Rate: <strong className="text-[#0a0a0a]">₹{Number(s.penalty_rate_per_hr).toLocaleString("en-IN")}/hr</strong></span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#e5e5e5]">
                  <button
                    type="button"
                    onClick={() => setQrShipment(s)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white hover:bg-neutral-100 border border-[#e5e5e5] hover:border-[#111111] text-[#0a0a0a] transition"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    Show Signed QR
                  </button>

                  <Link
                    to={`/shipments/${s.id}`}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-[#0a0a0a] hover:bg-[#171717] text-white transition"
                  >
                    <span>Inspect &amp; Map</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {qrShipment && (
        <QRGeneratorModal shipment={qrShipment} onClose={() => setQrShipment(null)} />
      )}

      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl border border-[#111111] max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Ship className="w-5 h-5 text-[#ff3232]" />
                <h3 className="font-serif text-xl font-bold text-[#0a0a0a]">
                  Create New Coastal Shipment
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-[#0a0a0a] hover:bg-neutral-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateShipment} className="space-y-4 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#171717] mb-1">
                    Shipment Code (optional)
                  </label>
                  <input
                    type="text"
                    value={shipmentCode}
                    onChange={(e) => setShipmentCode(e.target.value)}
                    placeholder="GD-NMP-2026-105"
                    className="w-full rounded-xl border border-[#e5e5e5] focus:border-[#0a0a0a] focus:outline-none px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#171717] mb-1">
                    Importer Stakeholder (EXPORTER_IMPORTER)
                  </label>
                  <select
                    value={importerId}
                    onChange={(e) => setImporterId(e.target.value)}
                    className="w-full rounded-xl border border-[#e5e5e5] focus:border-[#0a0a0a] focus:outline-none px-3 py-2 text-xs bg-white"
                  >
                    <option value="">-- Optional / Unassigned --</option>
                    {importersList.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name} ({st.email})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#171717] mb-1">
                  Cargo Description
                </label>
                <input
                  type="text"
                  value={cargoDesc}
                  onChange={(e) => setCargoDesc(e.target.value)}
                  placeholder="250 Bags Export Cashews & Spices"
                  className="w-full rounded-xl border border-[#e5e5e5] focus:border-[#0a0a0a] focus:outline-none px-3 py-2 text-xs"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#171717] mb-1">Origin</label>
                  <input
                    type="text"
                    value={originName}
                    onChange={(e) => setOriginName(e.target.value)}
                    className="w-full rounded-xl border border-[#e5e5e5] focus:border-[#0a0a0a] focus:outline-none px-3 py-2 text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#171717] mb-1">
                    Destination
                  </label>
                  <input
                    type="text"
                    value={destinationName}
                    onChange={(e) => setDestinationName(e.target.value)}
                    className="w-full rounded-xl border border-[#e5e5e5] focus:border-[#0a0a0a] focus:outline-none px-3 py-2 text-xs"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 bg-[#fafafa] p-3 rounded-xl border border-[#e5e5e5] tabular-nums">
                <div>
                  <label className="block text-[11px] font-semibold text-[#525252] mb-1">
                    Wind Limit (km/h)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={windThreshold}
                    onChange={(e) => setWindThreshold(e.target.value)}
                    className="w-full rounded-lg border border-[#e5e5e5] focus:border-[#0a0a0a] focus:outline-none px-2.5 py-1.5 text-xs bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#525252] mb-1">
                    Wave Limit (m)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={waveThreshold}
                    onChange={(e) => setWaveThreshold(e.target.value)}
                    className="w-full rounded-lg border border-[#e5e5e5] focus:border-[#0a0a0a] focus:outline-none px-2.5 py-1.5 text-xs bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#525252] mb-1">
                    Penalty (₹/hr)
                  </label>
                  <input
                    type="number"
                    step="100"
                    value={penaltyRate}
                    onChange={(e) => setPenaltyRate(e.target.value)}
                    className="w-full rounded-lg border border-[#e5e5e5] focus:border-[#0a0a0a] focus:outline-none px-2.5 py-1.5 text-xs bg-white"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-[#171717]">
                <input
                  type="checkbox"
                  checked={weatherWaived}
                  onChange={(e) => setWeatherWaived(e.target.checked)}
                  className="accent-[#0a0a0a]"
                />
                Waive negligence penalty (₹0) on verified severe weather / force majeure
              </label>

              <div className="border-t border-[#e5e5e5] pt-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-[#0a0a0a]">
                    Multi-Stage Custody Route ({stages.length} stage{stages.length === 1 ? "" : "s"})
                  </span>
                  <button
                    type="button"
                    onClick={addStage}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white hover:bg-neutral-100 text-[#0a0a0a] border border-[#111111]"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Stage
                  </button>
                </div>

                <div className="space-y-3">
                  {stages.map((st, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-[#e5e5e5] bg-[#fafafa] p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-[#0a0a0a]">
                          Stage #{idx + 1}
                        </span>
                        <div className="flex items-center gap-3">
                          <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#171717]">
                            <input
                              type="checkbox"
                              checked={st.is_sea_leg}
                              onChange={(e) => updateStage(idx, "is_sea_leg", e.target.checked)}
                              className="accent-[#0a0a0a]"
                            />
                            Offshore Sea Leg
                          </label>
                          {stages.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeStage(idx)}
                              className="text-[#ff3232] hover:text-[#e02424]"
                              title="Remove stage"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={st.stage_name}
                          onChange={(e) => updateStage(idx, "stage_name", e.target.value)}
                          placeholder="Stage name"
                          className="rounded-lg border border-[#e5e5e5] focus:border-[#0a0a0a] focus:outline-none px-2.5 py-1.5 text-xs bg-white"
                          required
                        />
                        <input
                          type="datetime-local"
                          value={st.expected_deadline}
                          onChange={(e) => updateStage(idx, "expected_deadline", e.target.value)}
                          className="rounded-lg border border-[#e5e5e5] focus:border-[#0a0a0a] focus:outline-none px-2.5 py-1.5 text-xs bg-white"
                          required
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] text-[#525252] mb-0.5">Giver</label>
                          <select
                            value={st.giver_id}
                            onChange={(e) => updateStage(idx, "giver_id", e.target.value)}
                            className="w-full rounded-lg border border-[#e5e5e5] focus:border-[#0a0a0a] focus:outline-none px-2 py-1.5 text-xs bg-white"
                          >
                            {stakeholders.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.name} ({u.role})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] text-[#525252] mb-0.5">Receiver</label>
                          <select
                            value={st.receiver_id}
                            onChange={(e) => updateStage(idx, "receiver_id", e.target.value)}
                            className="w-full rounded-lg border border-[#e5e5e5] focus:border-[#0a0a0a] focus:outline-none px-2 py-1.5 text-xs bg-white"
                          >
                            {stakeholders.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.name} ({u.role})
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-4 gap-1.5 tabular-nums">
                        <input
                          type="number"
                          step="any"
                          value={st.origin_lat}
                          onChange={(e) => updateStage(idx, "origin_lat", e.target.value)}
                          placeholder="Orig Lat"
                          className="rounded-lg border border-[#e5e5e5] focus:border-[#0a0a0a] focus:outline-none px-2 py-1 text-[11px] bg-white"
                          required
                        />
                        <input
                          type="number"
                          step="any"
                          value={st.origin_lng}
                          onChange={(e) => updateStage(idx, "origin_lng", e.target.value)}
                          placeholder="Orig Lng"
                          className="rounded-lg border border-[#e5e5e5] focus:border-[#0a0a0a] focus:outline-none px-2 py-1 text-[11px] bg-white"
                          required
                        />
                        <input
                          type="number"
                          step="any"
                          value={st.dest_lat}
                          onChange={(e) => updateStage(idx, "dest_lat", e.target.value)}
                          placeholder="Dest Lat"
                          className="rounded-lg border border-[#e5e5e5] focus:border-[#0a0a0a] focus:outline-none px-2 py-1 text-[11px] bg-white"
                          required
                        />
                        <input
                          type="number"
                          step="any"
                          value={st.dest_lng}
                          onChange={(e) => updateStage(idx, "dest_lng", e.target.value)}
                          placeholder="Dest Lng"
                          className="rounded-lg border border-[#e5e5e5] focus:border-[#0a0a0a] focus:outline-none px-2 py-1 text-[11px] bg-white"
                          required
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {createError && (
                <div className="text-xs font-medium text-[#0a0a0a] bg-[#fff5f5] border border-[#ff3232] rounded-xl p-2.5">
                  {createError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-white hover:bg-neutral-100 border border-[#e5e5e5] text-[#0a0a0a]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-[#0a0a0a] hover:bg-[#171717] text-white disabled:opacity-50"
                >
                  {creating ? "Creating..." : "Create & Sign QR"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
