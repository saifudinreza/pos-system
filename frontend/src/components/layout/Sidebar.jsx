"use client";

// ============================================================
// Sidebar.jsx, Menu navigasi kiri
// Hanya desktop (lg+); di HP/tablet perannya diganti BottomNav.
// Daftar menu ada di navItems.js. Role-based: admin, kasir, user, developer
// developer = akses semua + menu /dev/subscriptions + /users
// ============================================================

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import useAuthStore from "@/stores/authStore";
import LogoMark from "@/components/brand/LogoMark";
import { navFor, isActivePath } from "./navItems";

// ============================================================
// NavItem, Satu baris menu di sidebar
//
// Props:
//   href     : URL tujuan
//   Icon     : komponen icon dari Lucide React
//   label    : teks label menu
//   isActive : apakah halaman ini sedang aktif?
//   badge    : text badge opsional (contoh: "DEV")
// ============================================================
const NavItem = ({ href, Icon, label, isActive, badge }) => (
  <Link
    href={href}
    className={`
      flex items-center gap-3 px-3 py-2.5 font-semibold text-sm
      border-2 transition-all duration-100
      ${isActive
        // Aktif: background kuning + border hitam + shadow neobrutalism
        ? "bg-brand-yellow border-brand-black"
        // Tidak aktif: transparan, hover efek kuning muda
        : "border-transparent text-brand-black/70 hover:bg-brand-yellow/30 hover:border-brand-black/30"
      }
    `}
    // Shadow hanya untuk item aktif (efek neobrutalism)
    style={isActive ? { boxShadow: "2px 2px 0 var(--shadow)" } : undefined}
  >
    {/* Icon dari Lucide React, size 16px, stroke lebih tebal (2.5) */}
    <Icon size={16} className="shrink-0" strokeWidth={2.5} />
    {/* Label teks, flex-1 agar mengisi ruang, truncate untuk teks panjang */}
    <span className="flex-1 truncate">{label}</span>
    {/* Badge opsional, contoh: "DEV" untuk menu developer */}
    {badge && (
      <span className="text-[9px] font-black bg-brand-black text-white px-1.5 py-0.5 font-mono shrink-0">
        {badge}
      </span>
    )}
    
  </Link>
);

/**
 * Sidebar, menu navigasi kiri role-based (lihat header file untuk deskripsi).
 *
 * Catatan: `mounted`
 * mencegah hydration mismatch karena user diambil dari localStorage.
 */
export default function Sidebar() {
  // usePathname() → string URL saat ini, misal "/dashboard" atau "/products"
  // Dipakai untuk menandai menu mana yang "aktif" (sedang dibuka)
  const pathname = usePathname();

  // Ambil user dari global state (Zustand authStore)
  // Selector (s) => s.user supaya komponen hanya re-render kalau s.user berubah
  const user = useAuthStore((s) => s.user);
  const role = user?.role ?? "kasir";
  const plan = user?.effective_plan ?? user?.subscription_plan ?? "free";

  // mounted: mencegah hydration mismatch
  // Saat Next.js render di server, localStorage tidak tersedia
  // sehingga user bisa jadi null. Setelah mount di browser, user sudah terisi.
  // Kita sembunyikan menu sampai mounted=true agar tidak ada "flash"
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);

  const isDevUser = mounted && role === "developer";

  return (
      <aside className="hidden lg:flex w-60 shrink-0 bg-brand-cream border-r-2 border-brand-black flex-col">

        {/* ── Logo + tombol tutup (mobile) ── */}
        <div className="px-4 py-4 border-b-2 border-brand-black flex items-center justify-between shrink-0">
          <Link href="/dashboard" className="flex items-center gap-2">
            <LogoMark size={32} />
            <span className="font-serif text-xl">SiKasirAI</span>
          </Link>
        </div>

        {/* ── Area navigasi ──
            overflow-y-auto: bisa di-scroll kalau menu banyak
            space-y-4: jarak antar group menu
        ── */}
        <nav className="flex-1 overflow-y-auto py-3 px-3 space-y-4 scrollbar-thin">

          {/* Render grup menu sesuai peran (navItems.js)
              mounted check: pastikan sudah di browser sebelum render
              (karena effectiveRole bergantung pada localStorage via authStore)
          */}
          {mounted && navFor(role).map((group) => {
            return (
              <div key={group.label}>
                {/* Label group, huruf kecil uppercase, warna abu muda */}
                <p className="text-xs font-semibold text-brand-black/50 mb-1.5 px-3">
                  {group.label}
                </p>
                <div className="space-y-0.5">
                  {group.items.map((item) => (
                    <NavItem
                      key={item.href}
                      {...item}
                      // isActive: cek apakah pathname saat ini cocok dengan href menu
                      // pathname.startsWith(href + "/") untuk handle sub-halaman
                      // contoh: /orders/5 → menu "Pesanan" (/orders) tetap aktif
                      isActive={isActivePath(pathname, item.href)}
                    />
                  ))}
                </div>
              </div>
            );
          })}

        </nav>

        {/* ── User card, klik untuk ke halaman profil ── */}
        <Link
          href="/profile"
          className="block px-3 py-3 border-t-2 border-brand-black bg-white hover:bg-brand-yellow/20 transition-colors shrink-0 group"
          suppressHydrationWarning
        >
          <div className="flex items-center gap-2.5">
            {/* Avatar */}
            <div
              className="w-10 h-10 bg-brand-yellow border-2 border-brand-black flex items-center justify-center font-black text-sm shrink-0"
              style={{ boxShadow: "2px 2px 0 var(--shadow)" }}
              suppressHydrationWarning
            >
              {mounted ? (user?.name?.[0]?.toUpperCase() ?? "?") : "?"}
            </div>

            <div className="min-w-0 flex-1" suppressHydrationWarning>
              {/* Nama */}
              <p className="font-bold text-sm text-brand-black truncate leading-tight">
                {mounted ? (user?.name ?? "User") : "User"}
              </p>
              {/* Email */}
              <p className="text-[10px] text-brand-black/40 font-mono truncate leading-tight mt-0.5">
                {mounted ? (user?.email ?? "") : ""}
              </p>
              {/* Badges: role + plan */}
              <div className="flex items-center gap-1 mt-1 flex-wrap">
                {mounted && isDevUser ? (
                  <span className="text-[8px] bg-brand-black text-brand-yellow px-1.5 py-0.5 font-black font-mono">DEVELOPER</span>
                ) : mounted ? (
                  <>
                    <span className="text-[8px] bg-brand-black/10 text-brand-black px-1.5 py-0.5 font-black font-mono capitalize border border-brand-black/20">
                      {role}
                    </span>
                    <span className={`text-[8px] px-1.5 py-0.5 font-black font-mono uppercase border ${
                      plan === "enterprise" ? "bg-brand-black text-white border-brand-black"
                      : plan === "pro"      ? "bg-brand-yellow text-brand-black border-brand-black"
                      :                       "bg-white text-brand-black/40 border-brand-black/20"
                    }`}>
                      {plan === "free" ? "FREE" : plan}
                    </span>
                  </>
                ) : null}
              </div>
            </div>

            {/* Arrow */}
            <span className="text-brand-black/20 group-hover:text-brand-black/50 transition-colors text-xs shrink-0">→</span>
          </div>
        </Link>
      </aside>
  );
}
