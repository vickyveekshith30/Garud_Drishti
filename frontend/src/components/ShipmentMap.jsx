import React, { useEffect, useMemo } from "react";
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

function makePinIcon(colorHex, size = 16) {
  return new L.DivIcon({
    className: "garud-map-pin",
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${colorHex};border:3px solid #ffffff;box-shadow:0 2px 6px rgba(0,0,0,0.38);"></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

const waypointIcon = makePinIcon("#0284c7", 14);
const confirmedIcon = makePinIcon("#059669", 16);
const delayedIcon = makePinIcon("#e11d48", 18);

function FitRouteBounds({ points }) {
  const map = useMap();
  useEffect(() => {
    if (!points || points.length === 0) return;
    if (points.length === 1) {
      map.setView(points[0], 11);
      return;
    }
    const bounds = L.latLngBounds(points);
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [32, 32], maxZoom: 12 });
    }
  }, [map, points]);
  return null;
}

export default function ShipmentMap({ stages = [], ledger = [] }) {
  const { center, segments, pins, allPoints } = useMemo(() => {
    const validStages = stages.filter(
      (s) => typeof s.origin_lat === "number" && typeof s.dest_lat === "number"
    );
    if (!validStages.length) {
      return {
        center: [12.9255, 74.8058],
        segments: [],
        pins: [],
        allPoints: [[12.9255, 74.8058]],
      };
    }

    const segList = [];
    const markerList = [];
    const pts = [];

    validStages.forEach((st) => {
      const o = [st.origin_lat, st.origin_lng];
      const d = [st.dest_lat, st.dest_lng];
      const isDelayed = st.status === "LATE" || st.status === "MISSED";

      if (st.is_sea_leg) {
        const midLat = (st.origin_lat + st.dest_lat) / 2;
        const rawMidLng = (st.origin_lng + st.dest_lng) / 2;
        const seawardOffset = rawMidLng < 77.5 ? -0.65 : 0.65;
        const mid = [midLat, rawMidLng + seawardOffset];
        segList.push({ id: `seg-${st.id}`, isSea: true, positions: [o, mid, d] });
        pts.push(o, mid, d);
      } else {
        segList.push({ id: `seg-${st.id}`, isSea: false, positions: [o, d] });
        pts.push(o, d);
      }

      markerList.push({
        id: `origin-${st.id}`,
        pos: o,
        title: `Stage #${st.stage_order} Origin: ${st.stage_name}`,
        status: st.status,
        variant: "waypoint",
      });

      markerList.push({
        id: `dest-${st.id}`,
        pos: d,
        title: `Stage #${st.stage_order} Dest: ${st.stage_name}`,
        status: st.status,
        variant: isDelayed ? "delayed" : st.status === "CONFIRMED" ? "confirmed" : "waypoint",
      });
    });

    ledger.forEach((blk, i) => {
      if (typeof blk.gps_lat === "number" && typeof blk.gps_lng === "number") {
        const p = [blk.gps_lat, blk.gps_lng];
        pts.push(p);
        markerList.push({
          id: `ledger-${blk.id}`,
          pos: p,
          title: `Confirmed Handover #${blk.sequence_number || i + 1} (${blk.current_hash.slice(0, 10)}...)`,
          status: blk.synced_from_offline ? "OFFLINE SYNCED" : "CONFIRMED",
          variant: "confirmed",
        });
      }
    });

    return {
      center: [validStages[0].origin_lat, validStages[0].origin_lng],
      segments: segList,
      pins: markerList,
      allPoints: pts,
    };
  }, [stages, ledger]);

  return (
    <div className="h-80 w-full rounded-xl overflow-hidden border border-slate-200">
      <MapContainer center={center} zoom={7} scrollWheelZoom={false}>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <FitRouteBounds points={allPoints} />
        {segments.map((seg) => (
          <Polyline
            key={seg.id}
            positions={seg.positions}
            pathOptions={
              seg.isSea
                ? { color: "#0f766e", weight: 4, dashArray: "8 8" }
                : { color: "#0284c7", weight: 4 }
            }
          />
        ))}
        {pins.map((pin) => (
          <Marker
            key={pin.id}
            position={pin.pos}
            icon={
              pin.variant === "delayed"
                ? delayedIcon
                : pin.variant === "confirmed"
                ? confirmedIcon
                : waypointIcon
            }
          >
            <Popup>
              <div className="text-xs">
                <div className="font-bold text-slate-900">{pin.title}</div>
                <div className="text-slate-600 mt-0.5">Status: {pin.status}</div>
                <div className="text-[11px] text-slate-500">
                  {pin.pos[0].toFixed(4)}, {pin.pos[1].toFixed(4)}
                </div>
              </div>
            </Popup>
          </Marker>
        ))}
      </MapContainer>
    </div>
  );
}
