import { openDB } from "idb";

const DB_NAME = "garud_drishti_offline_db";
const DB_VERSION = 2;
const STORE_SCANS = "pending_scans";
const STORE_SHIPMENTS = "cached_shipments";
const STORE_LISTS = "cached_lists";

async function getDB() {
  return openDB(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(STORE_SCANS)) {
        db.createObjectStore(STORE_SCANS, { keyPath: "client_queue_id" });
      }
      if (!db.objectStoreNames.contains(STORE_SHIPMENTS)) {
        db.createObjectStore(STORE_SHIPMENTS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_LISTS)) {
        db.createObjectStore(STORE_LISTS, { keyPath: "key" });
      }
    },
  });
}

export async function enqueueOfflineScan(scanPayload) {
  const db = await getDB();
  const item = {
    client_queue_id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    qr_token: scanPayload.qr_token,
    stage_id: scanPayload.stage_id,
    gps_lat: scanPayload.gps_lat,
    gps_lng: scanPayload.gps_lng,
    scanned_at: scanPayload.scanned_at || new Date().toISOString(),
  };
  await db.put(STORE_SCANS, item);
  return item;
}

export async function getQueuedScans() {
  const db = await getDB();
  return db.getAll(STORE_SCANS);
}

export async function removeQueuedScans(ids = []) {
  if (!ids.length) return;
  const db = await getDB();
  const tx = db.transaction(STORE_SCANS, "readwrite");
  for (const id of ids) {
    await tx.store.delete(id);
  }
  await tx.done;
}

export async function clearOfflineQueue() {
  const db = await getDB();
  await db.clear(STORE_SCANS);
}

export async function cacheShipmentDetail(shipment) {
  if (!shipment?.id) return;
  const db = await getDB();
  await db.put(STORE_SHIPMENTS, shipment);
}

export async function getCachedShipmentDetail(id) {
  if (!id) return null;
  const db = await getDB();
  return db.get(STORE_SHIPMENTS, id);
}

export async function cacheShipmentList(key, items) {
  if (!key) return;
  const db = await getDB();
  await db.put(STORE_LISTS, { key, items: items || [] });
}

export async function getCachedShipmentList(key) {
  if (!key) return [];
  const db = await getDB();
  const rec = await db.get(STORE_LISTS, key);
  return rec?.items || [];
}
