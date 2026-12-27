"use client";

// ============================================================
// KasirLayout, Kerangka halaman POS (mode kasir, tanpa sidebar)
//
// Struktur: header tipis (status koneksi, jam, tombol ke dashboard & keluar)
// + area konten {children} (kasir/page.jsx) + BottomNav di HP & tablet.
//
// Catatan: Midtrans Snap JS TIDAK di-load di layout ini, dimuat on-demand
// oleh loadMidtransSnap() di kasir/page.jsx dengan data-client-key milik
// tenant, supaya tidak double-load dengan script inject manual.
//
// Mode offline: layout ini menyalakan mesin sinkronisasi (lib/offline/sync.js)
// dan menampilkan OfflineIndicator. Lihat docs/offline-pwa-plan.md.
// ============================================================

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useAuthStore from "@/stores/authStore";
import LogoMark from "@/components/brand/LogoMark";
import BottomNav from "@/components/layout/BottomNav";
import Toaster from "@/components/mobile/Toaster";
import UpgradeModal from "@/components/ui/UpgradeModal";
import OfflineIndicator from "@/components/kasir/OfflineIndicator";
import useOfflineStore from "@/stores/offlineStore";
import { startSyncEngine } from "@/lib/offline/sync";
import { clearCatalog } from "@/lib/offline/db";

export default function KasirLayout({ children }) {
  // ── State: hidrasi auth store + guard mounted (cegah mismatch SSR) ──
  const hydrateFromStorage = useAuthStore((s) => s.hydrateFromStorage);
  const { user, logout }   = useAuthStore();
  const router = useRouter();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    hydrateFromStorage();
    setMounted(true);
    // Simpan halaman kasir di service worker supaya bisa dibuka saat offline
    navigator.serviceWorker?.ready
      .then((reg) => reg.active?.postMessage({ type: "CACHE_KASIR" }))
      .catch(() => {});
    // Sinkronisasi offline: unduh katalog, kirim antrian, pantau koneksi
    return startSyncEngine();
  }, [hydrateFromStorage]);

  /**
   * handleLogout, Logout lalu redirect ke halaman login.
   * Transaksi offline yang belum terkirim TIDAK dihapus (tersimpan per toko di
   * perangkat & dikirim saat login lagi), tapi kasir diberi tahu dulu.
   */
  const handleLogout = async () => {
    const { pendingCount, online } = useOfflineStore.getState();
    if (pendingCount > 0 && !confirm(
      `Masih ada ${pendingCount} transaksi offline yang belum terkirim ke server.\n\n` +
      "Transaksi tetap tersimpan di perangkat ini dan dikirim otomatis saat kamu masuk lagi " +
      (online ? "di perangkat ini." : "di perangkat ini dengan internet.") + "\n\nKeluar sekarang?"
    )) return;

    try { await logout(); } catch { /* offline: sesi lokal tetap dihapus */ }
    await clearCatalog().catch(() => {});
    navigator.serviceWorker?.controller?.postMessage({ type: "CLEAR_PAGES" });
    router.push("/login");
  };

  return (
    <>
    <Toaster />
    <UpgradeModal />
    {/* Catatan: Midtrans Snap JS TIDAK di-load di sini, dimuat on-demand oleh
        loadMidtransSnap() di kasir/page.jsx dengan data-client-key milik tenant,
        supaya tidak double-load dengan script inject manual. */}
    <div className="app-shell flex flex-col bg-brand-cream overflow-hidden">
      {/* Kasir Navbar, minimal, no sidebar */}
      <header className="pt-safe shrink-0 z-10 bg-brand-cream border-b border-brand-black">
      <div className="h-14 flex items-center justify-between px-4 lg:px-7">
        <div className="flex items-center gap-3">
          <LogoMark size={32} />
          <span className="font-serif text-xl">SiKasirAI</span>
        </div>

        <div className="flex items-center gap-3">
          {/* Status koneksi & antrian transaksi offline */}
          {mounted && <OfflineIndicator />}

          {/* Current time */}
          <span className="text-brand-muted text-sm font-mono hidden md:block" suppressHydrationWarning>
            {mounted ? new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }) : ""}
          </span>

          {/* User info */}
          <span className="text-sm font-semibold hidden sm:block" suppressHydrationWarning>
            {mounted ? user?.name : ""}
          </span>

          {/* Back to dashboard */}
          <Link
            href="/dashboard"
            className="hidden lg:flex items-center min-h-[40px] text-sm font-semibold px-4 rounded-full border border-brand-black hover:bg-brand-sand"
          >
            Dashboard
          </Link>

          {/* Logout */}
          <button
            onClick={handleLogout}
            className="hidden lg:block min-h-[40px] text-sm font-semibold px-4 rounded-full text-brand-muted hover:text-danger hover:bg-red-50"
          >
            Keluar
          </button>
        </div>
      </div>
      </header>

      {/* Page content */}
      <div className="flex-1 min-h-0 overflow-hidden">
        {children}
      </div>

      <BottomNav onLogout={handleLogout} />
    </div>
    </>
  );
}
