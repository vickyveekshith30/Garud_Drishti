import React from "react";
import { Link } from "react-router-dom";
import { Anchor, LogOut, Wifi, WifiOff, RefreshCw } from "lucide-react";
import { useAuth } from "../context/AuthContext";

export default function Navbar({
  isOffline = false,
  onToggleOffline = null,
  queuedCount = 0,
  onSyncOffline = null,
  syncing = false,
}) {
  const { user, logout } = useAuth();

  return (
    <header className="bg-maritime-900 text-white border-b border-maritime-800 sticky top-0 z-30">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <Link to="/" className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-sky-500/20 border border-sky-400/40 flex items-center justify-center text-sky-300">
            <Anchor className="w-5 h-5" />
          </div>
          <div>
            <div className="font-bold tracking-tight text-base leading-tight">Garud Drishti</div>
            <div className="text-[11px] text-sky-200/80 leading-none">
              Coastal &amp; Port Fault Attribution
            </div>
          </div>
        </Link>

        {user && (
          <div className="flex items-center gap-2 sm:gap-3">
            {queuedCount > 0 && onSyncOffline && (
              <button
                type="button"
                onClick={onSyncOffline}
                disabled={syncing || isOffline}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 disabled:opacity-50 transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
                Sync ({queuedCount})
              </button>
            )}

            {onToggleOffline && (
              <button
                type="button"
                onClick={onToggleOffline}
                title="Simulate Offline Port Yard Mode"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition ${
                  isOffline
                    ? "bg-amber-500/20 border-amber-400 text-amber-200"
                    : "bg-emerald-500/15 border-emerald-400/30 text-emerald-200 hover:bg-emerald-500/25"
                }`}
              >
                {isOffline ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{isOffline ? "Offline Mode" : "Online"}</span>
              </button>
            )}

            <div className="hidden md:block text-right">
              <div className="text-xs font-semibold text-white">{user.name}</div>
              <div className="text-[11px] text-sky-300">{user.role}</div>
            </div>

            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/20 text-white transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
