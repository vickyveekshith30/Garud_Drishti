import { useCallback, useEffect, useRef, useState } from "react";
import api from "../api/client";
import {
  enqueueOfflineScan,
  getQueuedScans,
  removeQueuedScans,
} from "../utils/offlineQueue";

/**
 * Shared IndexedDB offline scan queue & auto-sync hook for dashboards and detail views.
 */
export function useOfflineSync(onAfterSync = null) {
  const [isOfflineSim, setIsOfflineSim] = useState(!navigator.onLine);
  const [queuedScans, setQueuedScans] = useState([]);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const afterSyncRef = useRef(onAfterSync);
  const syncLockRef = useRef(false);

  useEffect(() => {
    afterSyncRef.current = onAfterSync;
  }, [onAfterSync]);

  const refreshQueue = useCallback(async () => {
    const items = await getQueuedScans();
    setQueuedScans(items || []);
  }, []);

  const syncOfflineQueue = useCallback(async () => {
    if (syncLockRef.current) return null;
    const items = await getQueuedScans();
    if (!items.length) return null;
    syncLockRef.current = true;
    setSyncing(true);
    try {
      const res = await api.post("/scans/offline-sync", {
        scans: items.map((it) => ({
          qr_token: it.qr_token,
          stage_id: it.stage_id,
          gps_lat: it.gps_lat,
          gps_lng: it.gps_lng,
          scanned_at: it.scanned_at,
          client_queue_id: it.client_queue_id,
        })),
      });
      const results = res.data?.results || [];
      const succeededIds = results
        .filter((r) => r.success && r.client_queue_id)
        .map((r) => r.client_queue_id);
      await removeQueuedScans(succeededIds);
      await refreshQueue();
      if (afterSyncRef.current) {
        await afterSyncRef.current();
      }
      const failedMsgs = results
        .filter((r) => !r.success)
        .map((r) => r.message)
        .filter(Boolean);
      const summary = `Synced ${res.data?.succeeded_count || 0} of ${res.data?.processed_count || 0} offline scan(s).`;
      setSyncMessage(failedMsgs.length ? `${summary} Rejected: ${failedMsgs[0]}` : summary);
      return res.data;
    } catch {
      setSyncMessage("Offline sync failed; queued scans remain safely stored in IndexedDB.");
      return null;
    } finally {
      syncLockRef.current = false;
      setSyncing(false);
    }
  }, [refreshQueue]);

  useEffect(() => {
    refreshQueue();
    const handleOnline = () => {
      setIsOfflineSim(false);
      syncOfflineQueue();
    };
    const handleOffline = () => setIsOfflineSim(true);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [refreshQueue, syncOfflineQueue]);

  const submitScanOrQueue = useCallback(
    async (payload) => {
      if (isOfflineSim || !navigator.onLine) {
        await enqueueOfflineScan(payload);
        await refreshQueue();
        return {
          message: "Offline mode active: scan stored safely in IndexedDB queue.",
        };
      }
      const res = await api.post("/scans/confirm", payload);
      if (afterSyncRef.current) {
        await afterSyncRef.current();
      }
      return res.data;
    },
    [isOfflineSim, refreshQueue]
  );

  return {
    isOfflineSim,
    toggleOffline: () => setIsOfflineSim((prev) => !prev),
    queuedScans,
    syncing,
    syncMessage,
    setSyncMessage,
    syncOfflineQueue,
    submitScanOrQueue,
  };
}
