"use client";

// ============================================================
// DashboardLayout, Kerangka halaman dashboard
//
// Analogi: Ini seperti "bangunan kantor",
// terdiri dari 3 bagian tetap yang selalu ada di setiap halaman:
//   - Sidebar kiri  : menu navigasi
//   - Area tengah   : navbar atas + konten halaman (yang berganti-ganti)
//   - AI panel kanan: asisten AI (hanya untuk admin/pro/enterprise)
//
// Semua halaman di dalam folder (dashboard)/ secara otomatis
// dibungkus oleh layout ini. Ini adalah konsep Next.js 14 App Router:
//   src/app/(dashboard)/layout.jsx    → layout dibagi semua halaman dalam grup
//   src/app/(dashboard)/dashboard/page.jsx → konten halaman utama
//   src/app/(dashboard)/products/page.jsx  → konten halaman produk
//   ... dst
//
// Relasi:
//   - DashboardLayout → pakai useAuthStore untuk cek akses AI
//   - DashboardLayout → render Sidebar, Navbar, AISidebar
//   - {children}      → konten halaman aktif (berganti saat navigasi)
//
// Responsif:
//   - HP/tablet: header lengket + navigasi bawah (BottomNav), AI dibuka sebagai
//     lembar dari bawah, konten bisa ditarik untuk memuat ulang
//   - Desktop (lg+): sidebar tetap terlihat, AI panel bisa dibuka/ditutup
// ============================================================

import { Fragment, useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Sidebar    from "@/components/layout/Sidebar";
import Navbar     from "@/components/layout/Navbar";
import AISidebar  from "@/components/layout/AISidebar";
import BottomNav  from "@/components/layout/BottomNav";
import BottomSheet   from "@/components/mobile/BottomSheet";
import PullToRefresh from "@/components/mobile/PullToRefresh";
import Toaster       from "@/components/mobile/Toaster";
import { OPEN_AI_EVENT } from "@/lib/aiPanel";
import { waitForIdle } from "@/lib/axios";
import UpgradeModal from "@/components/ui/UpgradeModal";
import useAuthStore from "@/stores/authStore";

export default function DashboardLayout({ children }) {
  // Ambil fungsi dari authStore menggunakan selector
  // Selector (s) => s.xxx mencegah re-render berlebihan,
  // komponen hanya re-render kalau nilai yang di-select berubah
  const hydrateFromStorage = useAuthStore((s) => s.hydrateFromStorage);
  // Select user directly so the layout re-renders whenever user changes
  // (e.g. after fetchCurrentUser() updates role/subscription_plan post-payment)
  const user = useAuthStore((s) => s.user);

  const logout = useAuthStore((s) => s.logout);
  const router = useRouter();

  // Tarik untuk segarkan: ganti key → halaman dipasang ulang dan mengambil data baru
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = async () => {
    setRefreshKey((k) => k + 1);
    await waitForIdle();
  };
  const handleLogout = async () => {
    await logout();
    router.push("/login");
  };

  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  // Panel AI desktop: pilihan user ("open" | "closed") diingat di localStorage.
  // Kalau belum pernah memilih, panel tertutup supaya area kerja lebih lega.
  const [aiPref, setAiPref] = useState(null);
  useEffect(() => {
    try { setAiPref(window.localStorage.getItem("kasirai_ai_panel")); } catch {}
  }, []);
  const chooseAiPanel = (value) => {
    setAiPref(value);
    try { window.localStorage.setItem("kasirai_ai_panel", value); } catch {}
  };
  const aiDesktopOpen = aiPref === "open";

  useEffect(() => {
    const open = () => {
      if (window.matchMedia("(min-width: 1024px)").matches) chooseAiPanel("open");
      else setAiPanelOpen(true);
    };
    window.addEventListener(OPEN_AI_EVENT, open);
    return () => window.removeEventListener(OPEN_AI_EVENT, open);
  }, []);

  useEffect(() => {
    hydrateFromStorage();
    setMounted(true);
  }, [hydrateFromStorage]);

  // ── Nilai turunan: plan & role menentukan fitur yang tampil ──
  const plan   = user?.effective_plan ?? user?.subscription_plan ?? "free";
  const role   = user?.role ?? "kasir";
  const showAI = mounted && (
    role === "developer" ||
    role === "admin" ||
    plan === "pro" ||
    plan === "enterprise"
  );
  const isDev = mounted && role === "developer";

  return (
    // app-shell: layout penuh tinggi layar, tidak scroll secara keseluruhan
    // overflow-hidden: scroll hanya terjadi di area konten tengah, bukan keseluruhan page
    <div className="app-shell flex bg-brand-cream overflow-hidden">
      {/* Modal tawaran upgrade kontekstual (QRIS, export, kuota AI) */}
      <UpgradeModal />

      <Toaster />

      {/* ── Sidebar kiri, hanya desktop (lg+). Di HP/tablet diganti BottomNav ── */}
      <Sidebar />

      {/* ── Kolom tengah: Navbar + konten halaman ──
          flex-1: ambil sisa ruang setelah sidebar dan AI panel
          min-w-0: mencegah overflow konten (penting di flex layout)
          overflow-hidden: konten yang panjang di-scroll di dalam <main>
      ── */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">

        {/* Header selalu di atas; hanya konten di bawahnya yang bergulir */}
        <Navbar onLogout={handleLogout} onOpenAI={showAI ? () => setAiPanelOpen(true) : undefined} />

        {/* pb-28: ruang untuk tombol mengambang di HP */}
        <PullToRefresh as="main" onRefresh={refresh} className="px-3 sm:px-4 lg:px-6" innerClassName="pt-3 pb-28 sm:pt-4 lg:py-6">
          <Fragment key={refreshKey}>{children}</Fragment>
        </PullToRefresh>

        <BottomNav onLogout={handleLogout} />
      </div>

      {/* ── AI Sidebar kanan ──
          Hanya ditampilkan jika user punya akses (showAI = true):
          - Role admin ATAU
          - Email developer (donojomi@gmail.com) ATAU
          - Subscription plan pro/enterprise

          Di lg+ (desktop): panel tetap di sebelah kanan (width 72 = 18rem)
          Di bawah lg      : tombol di header → lembar dari bawah
      ── */}
      {showAI && (
        <>
          {/* Desktop: panel AI selalu visible, ada di samping konten
              hidden lg:flex = sembunyikan di mobile, tampilkan di desktop */}
          {aiDesktopOpen ? (
            <div className="hidden lg:flex lg:flex-col lg:w-96 lg:shrink-0">
              {/* alwaysVisible=true: panel tidak punya overlay/slide behavior */}
              <AISidebar
                isOpen={true}
                onClose={() => {}}
                alwaysVisible
                isDev={isDev}
                onCollapse={() => chooseAiPanel("closed")}
              />
            </div>
          ) : (
            /* Panel disembunyikan: tab tipis di tepi kanan untuk membukanya lagi */
            <button
              type="button"
              onClick={() => chooseAiPanel("open")}
              aria-label="Buka AI Assistant"
              className="hidden lg:flex shrink-0 w-10 flex-col items-center justify-center gap-3 bg-brand-black text-brand-yellow border-l-2 border-brand-black hover:bg-brand-black/85 transition-colors"
            >
              <span className="font-black font-mono text-xs [writing-mode:vertical-rl] rotate-180 tracking-widest">
                AI ASSISTANT
              </span>
              <span aria-hidden="true" className="font-black">‹</span>
            </button>
          )}

          {/* HP/tablet: lembar dari bawah, tarik ke bawah untuk menutup */}
          <BottomSheet isOpen={aiPanelOpen} onClose={() => setAiPanelOpen(false)} label="AI Assistant" bare full below={1024}>
            <div className="flex-1 min-h-0">
              <AISidebar isOpen onClose={() => setAiPanelOpen(false)} inSheet isDev={isDev} />
            </div>
          </BottomSheet>
        </>
      )}
    </div>
  );
}
