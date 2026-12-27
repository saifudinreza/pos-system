"use client";

// ============================================================
// BottomNav, navigasi utama di HP & tablet (di bawah lg)
//
// Lima tempat: Beranda, Pesanan, Kasir (menonjol di tengah), Produk, Lainnya.
// "Lainnya" membuka lembar berisi semua menu sesuai peran + tombol Keluar.
// ============================================================

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { Home, ClipboardList, MonitorCheck, Package, LayoutGrid, LogOut, Sparkles } from "lucide-react";
import useAuthStore from "@/stores/authStore";
import BottomSheet from "@/components/mobile/BottomSheet";
import { navFor, isActivePath } from "./navItems";

const TABS = [
  { href: "/dashboard", label: "Beranda", Icon: Home },
  { href: "/orders",    label: "Pesanan", Icon: ClipboardList },
  { href: "/kasir",     label: "Kasir",   Icon: MonitorCheck, main: true },
  { href: "/products",  label: "Produk",  Icon: Package },
];

/** onLogout: dipanggil tombol Keluar (kasir punya pemeriksaan antrian offline sendiri). */
export default function BottomNav({ onLogout }) {
  const pathname = usePathname();
  const user = useAuthStore((s) => s.user);
  const [mounted, setMounted] = useState(false);
  const [more, setMore] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => setMore(false), [pathname]);

  const role   = mounted ? (user?.role ?? "kasir") : "kasir";
  const plan   = user?.effective_plan ?? user?.subscription_plan ?? "free";
  const groups = navFor(role);
  const hrefs  = groups.flatMap((g) => g.items.map((i) => i.href));
  const tabs   = TABS.filter((t) => hrefs.includes(t.href));
  const onTab  = tabs.some((t) => isActivePath(pathname, t.href));
  const canUpgrade = mounted && role === "admin" && plan === "free";

  const item = "relative flex-1 min-w-0 flex flex-col items-center justify-end gap-1 pb-2 text-[11px] font-semibold";
  const Dot = () => (
    <motion.span layoutId="bottom-nav-dot" className="absolute top-0 h-[3px] w-8 rounded-b-full bg-brand-yellow" />
  );

  return (
    <>
      <nav aria-label="Navigasi utama" className="lg:hidden shrink-0 relative z-20 bg-white border-t border-brand-black pb-safe">
        <div className="flex h-16 px-1">
          {tabs.map(({ href, label, Icon, main }) => {
            const active = isActivePath(pathname, href);
            return (
              <Link key={href} href={href} aria-current={active ? "page" : undefined}
                className={`${item} ${active ? "text-brand-text" : "text-brand-muted"}`}>
                {main ? (
                  <span className={`absolute -top-5 w-14 h-14 rounded-full flex items-center justify-center ${active ? "bg-brand-yellow" : "bg-brand-black text-white"}`}
                    style={{ borderWidth: 4, borderColor: "var(--surface)" }}>
                    <Icon size={24} aria-hidden="true" />
                  </span>
                ) : (
                  <>
                    {active && <Dot />}
                    <Icon size={22} strokeWidth={active ? 2.4 : 1.9} aria-hidden="true" />
                  </>
                )}
                {label}
              </Link>
            );
          })}
          <button type="button" onClick={() => setMore(true)} aria-haspopup="dialog"
            className={`${item} ${!onTab ? "text-brand-text" : "text-brand-muted"}`}>
            {!onTab && <Dot />}
            <LayoutGrid size={22} strokeWidth={!onTab ? 2.4 : 1.9} aria-hidden="true" />
            Lainnya
          </button>
        </div>
      </nav>

      <BottomSheet isOpen={more} onClose={() => setMore(false)} title="Menu" below={1024}>
        {user && (
          <Link href="/profile" className="flex items-center gap-3 rounded-2xl bg-brand-black text-white p-4 mb-5">
            <span className="w-11 h-11 shrink-0 rounded-full bg-brand-yellow flex items-center justify-center font-bold">
              {user.name?.[0]?.toUpperCase() ?? "?"}
            </span>
            <span className="min-w-0">
              <span className="block font-semibold truncate">{user.name}</span>
              <span className="block text-sm text-white/70 truncate">{user.tenant_name ?? user.email}</span>
            </span>
          </Link>
        )}
        {groups.map((g) => (
          <section key={g.label} className="mb-5">
            <h3 className="text-lg mb-2">{g.label}</h3>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {g.items.map(({ href, Icon, label }) => {
                const active = isActivePath(pathname, href);
                return (
                  <Link key={href} href={href} onClick={() => setMore(false)} aria-current={active ? "page" : undefined}
                    className={`min-h-[84px] rounded-2xl px-2 py-3 flex flex-col items-center justify-center gap-2 text-center text-[13px] leading-tight font-semibold ${active ? "bg-brand-yellow" : "bg-brand-cream"}`}>
                    <Icon size={22} strokeWidth={1.9} aria-hidden="true" />
                    {label}
                  </Link>
                );
              })}
            </div>
          </section>
        ))}
        {canUpgrade && (
          <Link href="/upgrade?plan=pro" className="min-h-[52px] rounded-xl bg-brand-black text-white font-semibold flex items-center justify-center gap-2 mb-2">
            <Sparkles size={18} aria-hidden="true" /> Upgrade ke Pro
          </Link>
        )}
        <button type="button" onClick={onLogout} className="w-full min-h-[52px] rounded-xl font-semibold text-danger flex items-center justify-center gap-2">
          <LogOut size={18} aria-hidden="true" /> Keluar
        </button>
      </BottomSheet>
    </>
  );
}
