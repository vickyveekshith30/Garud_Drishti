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
    <header className="bg-[#0a0a0a] text-white border-b border-neutral-800 sticky top-0 z-30">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <Link to="/" className="flex items-center gap-2.5 group">
          <div className="relative w-9 h-9 rounded-lg bg-[#171717] border border-neutral-700 group-hover:border-white flex items-center justify-center text-white transition">
            <Anchor className="w-5 h-5" />
            <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[#ff3232] border-2 border-[#0a0a0a]" />
          </div>
          <div>
            <div className="font-serif font-bold tracking-tight text-base leading-tight text-white">
              Garud Drishti
            </div>
            <div className="text-[11px] text-neutral-400 leading-none">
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#ff3232] hover:bg-[#e02424] text-white disabled:opacity-50 transition"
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
                    ? "bg-[#ff3232]/15 border-[#ff3232] text-white"
                    : "bg-[#171717] border-neutral-700 text-neutral-200 hover:border-neutral-500"
                }`}
              >
                {isOffline ? (
                  <WifiOff className="w-3.5 h-3.5 text-[#ff3232]" />
                ) : (
                  <Wifi className="w-3.5 h-3.5 text-white" />
                )}
                <span className="hidden sm:inline">{isOffline ? "Offline Mode" : "Online"}</span>
              </button>
            )}

            <div className="hidden md:block text-right">
              <div className="text-xs font-semibold text-white">{user.name}</div>
              <div className="text-[11px] text-neutral-400">{user.role}</div>
            </div>

            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#171717] hover:bg-neutral-800 border border-neutral-700 text-white transition"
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
