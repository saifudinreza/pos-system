"use client";

// ============================================================
// OfflineIndicator, status koneksi & antrian transaksi di header kasir
//
//  - Online, antrian kosong       → titik hijau "Online"
//  - Menyinkron                   → ikon berputar
//  - Offline                      → oranye "Offline · N menunggu"
//  - Ada antrian / ada yang ditolak → angka + panel daftar (klik)
//
// Data dari offlineStore (diisi lib/offline/sync.js) + outbox di IndexedDB.
// ============================================================

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Wifi, WifiOff, RefreshCw, AlertTriangle, X } from "lucide-react";
import useOfflineStore from "@/stores/offlineStore";
import authService from "@/services/authService";
import { db } from "@/lib/offline/db";
import { syncNow, refreshCounts } from "@/lib/offline/sync";
import { formatCurrency } from "@/lib/utils";

const DAY_MS = 24 * 60 * 60 * 1000;

const fmtTime = (iso) =>
  iso ? new Date(iso).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "-";

export default function OfflineIndicator() {
  const { online, syncing, pendingCount, rejectedCount, oldestPendingAt, lastSyncAt } = useOfflineStore();
  const [open, setOpen] = useState(false);

  const tenantId = authService.getStoredUser()?.tenant_id;
  const entries = useLiveQuery(
    () => (open && tenantId
      ? db.outbox.where("tenant_id").equals(tenantId)
          .filter((o) => o.status !== "done").reverse().sortBy("created_at")
      : []),
    [open, tenantId],
    []
  );

  const stale = oldestPendingAt && Date.now() - new Date(oldestPendingAt).getTime() > DAY_MS;

  let tone  = "border-white/20 text-white/80";
  let label = "Online";
  let Icon  = Wifi;
  if (!online) {
    tone  = "border-orange-400 bg-orange-500/20 text-orange-100";
    label = pendingCount ? `Offline · ${pendingCount} menunggu` : "Offline";
    Icon  = WifiOff;
  } else if (pendingCount) {
    tone  = "border-brand-yellow bg-brand-yellow/20 text-white";
    label = `${pendingCount} menunggu kirim`;
  }
  if (syncing) Icon = RefreshCw;

  const removeRejected = async (entry) => {
    if (!confirm(`Hapus ${entry.local_number} dari perangkat ini? Transaksi ini TIDAK tercatat di server.`)) return;
    await db.outbox.delete(entry.client_uuid);
    refreshCounts();
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`Status koneksi: ${label}`}
        className={`flex items-center gap-1.5 text-xs font-bold px-2.5 py-1.5 border-2 transition-colors hover:bg-white/10 ${tone}`}
      >
        <Icon size={14} className={syncing ? "animate-spin" : ""} aria-hidden />
        <span className="hidden sm:inline">{label}</span>
        {!online && pendingCount > 0 && <span className="sm:hidden font-mono">{pendingCount}</span>}
        {rejectedCount > 0 && (
          <span className="flex items-center gap-0.5 text-red-300" title={`${rejectedCount} transaksi ditolak`}>
            <AlertTriangle size={13} aria-hidden />{rejectedCount}
          </span>
        )}
      </button>

      {open && (
        <div
          className="absolute right-0 top-full mt-2 w-80 max-w-[calc(100vw-2rem)] bg-white text-brand-black border-2 border-brand-black z-50"
          style={{ boxShadow: "4px 4px 0 var(--shadow)" }}
        >
          <div className="flex items-center justify-between px-3 py-2 border-b-2 border-brand-black">
            <p className="font-black text-sm">{online ? "Terhubung ke server" : "Mode offline"}</p>
            <button type="button" onClick={() => setOpen(false)} aria-label="Tutup" className="p-1 hover:bg-brand-cream">
              <X size={16} />
            </button>
          </div>

          <div className="px-3 py-2 text-xs space-y-1 border-b border-brand-black/10">
            {!online && (
              <p>Transaksi tunai & QRIS toko tetap bisa dicatat. Semuanya dikirim otomatis saat internet kembali.</p>
            )}
            {stale && (
              <p className="font-bold text-red-600">
                Ada transaksi yang belum terkirim lebih dari 24 jam. Sambungkan perangkat ke internet.
              </p>
            )}
            <p className="text-brand-black/50">Katalog terakhir diperbarui: {fmtTime(lastSyncAt)}</p>
          </div>

          <div className="max-h-64 overflow-y-auto">
            {entries.length === 0 ? (
              <p className="px-3 py-4 text-xs text-center text-brand-black/50">Semua transaksi sudah terkirim.</p>
            ) : entries.map((e) => (
              <div key={e.client_uuid} className="px-3 py-2 border-b border-brand-black/10 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold">{e.local_number}</span>
                  <span className="font-mono">{formatCurrency(e.total ?? 0)}</span>
                </div>
                <div className="flex items-center justify-between gap-2 text-brand-black/60">
                  <span>{fmtTime(e.created_at)} · {e.payload.payment_method === "qris" ? "QRIS" : "Tunai"}</span>
                  <span className={e.status === "rejected" ? "font-bold text-red-600" : "font-bold text-orange-600"}>
                    {e.status === "rejected" ? "Ditolak" : "Menunggu"}
                  </span>
                </div>
                {e.status === "rejected" && (
                  <div className="mt-1 flex items-start justify-between gap-2">
                    <p className="text-red-700">{e.reason}</p>
                    <button type="button" onClick={() => removeRejected(e)} className="shrink-0 underline font-bold">
                      Hapus
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="p-2">
            <button
              type="button"
              onClick={() => syncNow()}
              disabled={syncing}
              className="w-full flex items-center justify-center gap-2 text-xs font-black py-2 bg-brand-yellow border-2 border-brand-black disabled:opacity-60"
            >
              <RefreshCw size={14} className={syncing ? "animate-spin" : ""} aria-hidden />
              {syncing ? "Menyinkron..." : "Sinkron sekarang"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
