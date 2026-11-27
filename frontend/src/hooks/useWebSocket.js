import { useEffect, useRef } from "react";
import { WS_BASE } from "../api/client";

/**
 * Maintains a resilient WebSocket connection to /ws/{userId} across mobile data,
 * NAT gateways, and cloud proxies using periodic ping heartbeats and auto-reconnect.
 */
export function useWebSocket(userId, token, onMessage) {
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  useEffect(() => {
    if (!userId || !token) return;

    let socket = null;
    let heartbeatTimer = null;
    let reconnectTimer = null;
    let closedByCleanup = false;
    let retryDelayMs = 2000;

    const clearTimers = () => {
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const connect = () => {
      if (closedByCleanup) return;
      clearTimers();

      try {
        socket = new WebSocket(
          `${WS_BASE}/ws/${userId}?token=${encodeURIComponent(token)}`
        );
      } catch {
        scheduleReconnect();
        return;
      }

      socket.onopen = () => {
        retryDelayMs = 2000;
        heartbeatTimer = setInterval(() => {
          if (socket && socket.readyState === WebSocket.OPEN) {
            try {
              socket.send("ping");
            } catch {}
          }
        }, 25000);
      };

      socket.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (payload?.event === "pong" || payload?.event === "CONNECTED") return;
          onMessageRef.current?.(payload);
        } catch {}
      };

      socket.onerror = () => {
        // onclose handles cleanup and reconnect
      };

      socket.onclose = () => {
        clearTimers();
        if (!closedByCleanup) {
          scheduleReconnect();
        }
      };
    };

    const scheduleReconnect = () => {
      if (closedByCleanup || reconnectTimer) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      const delay = retryDelayMs;
      retryDelayMs = Math.min(retryDelayMs * 2, 10000);
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, delay);
    };

    const handleOnline = () => {
      if (!socket || socket.readyState === WebSocket.CLOSED) {
        retryDelayMs = 2000;
        connect();
      }
    };

    window.addEventListener("online", handleOnline);
    connect();

    return () => {
      closedByCleanup = true;
      window.removeEventListener("online", handleOnline);
      clearTimers();
      if (socket) {
        try {
          socket.close();
        } catch {}
      }
    };
  }, [userId, token]);
}
