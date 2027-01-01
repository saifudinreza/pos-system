"use client";

// ============================================================
// OfflineIndicator, status koneksi & antrian transaksi di header kasir
//
//  - Online, antrian kosong       → "Online" hijau
//  - Menyinkron                   → ikon berputar
//  - Offline                      → oranye "Offline · N menunggu"
//  - Ada antrian / ada yang ditolak → angka + panel daftar (klik)
//
// Data dari offlineStore (diisi lib/offline/sync.js) + outbox di IndexedDB.
// ============================================================

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Wifi, WifiOff, RefreshCw, AlertTriangle } from "lucide-react";
import BottomSheet from "@/components/mobile/BottomSheet";
import { neoButtonClass } from "@/components/ui/NeoButton";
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
      ? db.outbox.orderBy("created_at").reverse()
          .filter((o) => (o.tenant_id === tenantId || !o.tenant_id) && o.status !== "done").toArray()
      : []),
    [open, tenantId],
    []
  );

  const stale = oldestPendingAt && Date.now() - new Date(oldestPendingAt).getTime() > DAY_MS;

  let tone  = "text-success";
  let label = "Online";
  let Icon  = Wifi;
  if (!online) {
    tone  = "bg-orange-100 text-orange-900";
    label = pendingCount ? `Offline, ${pendingCount} menunggu` : "Offline";
    Icon  = WifiOff;
  } else if (pendingCount) {
    tone  = "bg-brand-sand text-brand-text";
    label = `${pendingCount} menunggu kirim`;
  }
  if (syncing) Icon = RefreshCw;

  const removeRejected = async (entry) => {
    if (!confirm(`Hapus ${entry.local_number} dari perangkat ini? Transaksi ini TIDAK tercatat di server.`)) return;
    await db.outbox.delete(entry.client_uuid);
    refreshCounts();
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`Status koneksi: ${label}`}
        className={`flex items-center gap-1.5 min-h-[40px] rounded-full text-sm font-semibold px-3 hover:bg-brand-sand ${tone}`}
      >
        <Icon size={14} className={syncing ? "animate-spin" : ""} aria-hidden />
        <span className="hidden sm:inline">{label}</span>
        {!online && pendingCount > 0 && <span className="sm:hidden font-mono">{pendingCount}</span>}
        {rejectedCount > 0 && (
          <span className="flex items-center gap-0.5 text-danger" title={`${rejectedCount} transaksi perlu dicek`}>
            <AlertTriangle size={13} aria-hidden />{rejectedCount}
          </span>
        )}
      </button>

      <BottomSheet isOpen={open} onClose={() => setOpen(false)} title={online ? "Terhubung ke server" : "Mode offline"} size="sm"
        footer={
          <button type="button" onClick={() => syncNow()} disabled={syncing}
            className={neoButtonClass({ variant: "primary", size: "lg", className: "w-full disabled:opacity-60" })}>
            <RefreshCw size={16} className={syncing ? "animate-spin" : ""} aria-hidden />
            {syncing ? "Menyinkron..." : "Sinkron sekarang"}
          </button>
        }>
          <div className="pb-3 text-sm space-y-1 border-b border-brand-black/10">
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

          <div>
            {entries.length === 0 ? (
              <p className="py-6 text-sm text-center text-brand-black/50">Semua transaksi sudah terkirim.</p>
            ) : entries.map((e) => (
              <div key={e.client_uuid} className="py-3 border-b border-brand-black/60 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold">{e.local_number}</span>
                  <span className="font-mono">{formatCurrency(e.total ?? 0)}</span>
                </div>
                <div className="flex items-center justify-between gap-2 text-brand-black/60">
                  <span>{fmtTime(e.created_at)}, {e.payload.payment_method === "qris" ? "QRIS" : "Tunai"}</span>
                  <span className={e.status === "rejected" || !e.tenant_id ? "font-bold text-red-600" : "font-bold text-orange-600"}>
                    {e.status === "rejected" ? "Ditolak" : e.tenant_id ? "Menunggu" : "Belum terkirim"}
                  </span>
                </div>
                {(e.status === "rejected" || !e.tenant_id) && (
                  <div className="mt-1 flex items-start justify-between gap-2">
                    <p className="text-red-700">
                      {e.reason ?? "Toko transaksi ini tidak dikenali. Catat ulang secara manual, lalu hapus."}
                    </p>
                    <button type="button" onClick={() => removeRejected(e)} className="shrink-0 underline font-bold">
                      Hapus
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
      </BottomSheet>
    </>
  );
}
