"use client";

// ============================================================
// Navbar, bar atas halaman dashboard
//
// Sengaja ramping (audit desain, issue #10): judul halaman, nama,
// peran, dan paket TIDAK diulang di sini karena sudah ada di judul
// halaman dan kartu akun di sidebar. Yang tersisa: logo (HP),
// ajakan upgrade untuk paket Free, tombol AI (HP), dan tombol Keluar (desktop;
// di HP ada di menu "Lainnya" pada BottomNav).
// ============================================================

import Link from "next/link";
import useAuthStore from "@/stores/authStore";
import LogoMark from "@/components/brand/LogoMark";
import { trackEvent } from "@/lib/analytics";
import { neoButtonClass } from "@/components/ui/NeoButton";
import { LogOut, MessageCircleQuestion, Sparkles } from "lucide-react";

export default function Navbar({ onLogout, onOpenAI }) {
  const user = useAuthStore((s) => s.user);

  const isDev  = user?.role === "developer";
  const plan   = user?.effective_plan ?? user?.subscription_plan ?? "free";
  // Ajakan upgrade hanya untuk pemilik/admin paket Free (kasir tidak bisa membayar langganan)
  const canUpgrade = !isDev && plan === "free" && user?.role !== "kasir";

  return (
    <header className="pt-safe bg-brand-cream lg:bg-white border-b-2 border-brand-black shrink-0 z-10">
      <div className="h-14 flex items-center justify-between px-4">
      {/* Kiri: logo hanya di mobile (di desktop sidebar sudah memuat logo) */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="lg:hidden flex items-center gap-2 min-w-0">
          <LogoMark size={26} />
          <span className="font-serif text-xl">SiKasirAI</span>
        </div>
      </div>

      {/* Kanan */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {canUpgrade && (
          <Link
            href="/upgrade?plan=pro"
            onClick={() => trackEvent("cta_click", { posisi: "navbar_app", tujuan: "upgrade" })}
            className={neoButtonClass({ variant: "primary", size: "sm", className: "font-black min-h-[40px]" })}
          >
            <Sparkles size={13} strokeWidth={2.5} />
            <span>Upgrade ke Pro</span>
          </Link>
        )}

        {onOpenAI && (
          <button type="button" onClick={onOpenAI} aria-label="Buka AI Assistant"
            className="lg:hidden w-11 h-11 -mr-1 rounded-full bg-brand-black text-white flex items-center justify-center">
            <MessageCircleQuestion size={20} />
          </button>
        )}

        <button
          onClick={onLogout}
          aria-label="Keluar"
          className="hidden lg:flex items-center justify-center gap-1.5 min-h-[40px] min-w-[40px] px-3 py-1.5 text-xs font-bold border-2 border-brand-black bg-white hover:bg-red-50 hover:border-red-500 hover:text-red-600 transition-all duration-150 whitespace-nowrap active:translate-x-[1px] active:translate-y-[1px] active:shadow-none"
          style={{ boxShadow: "2px 2px 0 var(--shadow)" }}
        >
          <LogOut size={13} strokeWidth={2.5} />
          <span className="hidden sm:inline">Keluar</span>
        </button>
      </div>
      </div>
    </header>
  );
}
