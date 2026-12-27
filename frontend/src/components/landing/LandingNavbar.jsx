"use client";

// ============================================================
// LandingNavbar, navigasi atas yang selalu menempel
//
// Transparan di atas hero, berlatar krem begitu halaman digulir.
// Di HP & tablet daftar tautan dibuka sebagai lembar dari bawah.
// ============================================================

import { useEffect, useState } from "react";
import Link from "next/link";
import { Menu } from "lucide-react";
import LogoMark from "@/components/brand/LogoMark";
import BottomSheet from "@/components/mobile/BottomSheet";
import { neoButtonClass } from "@/components/ui/NeoButton";
import { trackEvent } from "@/lib/analytics";

const NAV_LINKS = [
  { label: "Masalah", href: "#masalah" },
  { label: "Fitur",   href: "#fitur" },
  { label: "AI",      href: "#ai" },
  { label: "Harga",   href: "#harga" },
  { label: "FAQ",     href: "#faq" },
];

const trackSignup = () => trackEvent("cta_click", { posisi: "navbar", tujuan: "daftar" });

export default function LandingNavbar() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <nav className={`nv ${scrolled ? "s" : ""}`} aria-label="Navigasi utama">
      <div className="w">
        <Link href="/" className="logo"><LogoMark size={34} />SiKasirAI</Link>
        <ul>{NAV_LINKS.map((l) => <li key={l.href}><a href={l.href}>{l.label}</a></li>)}</ul>
        <div className="r">
          <Link href="/login" className="lg">Masuk</Link>
          <Link href="/register" className="b d" onClick={trackSignup}>Mulai gratis</Link>
          <button type="button" className="mn w-11 h-11 -mx-3 flex items-center justify-center" onClick={() => setOpen(true)}
            aria-label="Buka menu" aria-haspopup="dialog">
            <Menu size={24} />
          </button>
        </div>
      </div>

      <BottomSheet isOpen={open} onClose={() => setOpen(false)} title="Menu" below={1101}>
        <ul className="mb-4">
          {NAV_LINKS.map((l) => (
            <li key={l.href} className="border-b border-brand-black/60">
              <a href={l.href} onClick={() => setOpen(false)} className="flex items-center min-h-[52px] text-lg font-medium">{l.label}</a>
            </li>
          ))}
        </ul>
        <div className="grid gap-3 pb-safe">
          <Link href="/register" onClick={trackSignup} className={neoButtonClass({ variant: "primary", size: "lg", className: "w-full" })}>Mulai gratis</Link>
          <Link href="/login" className={neoButtonClass({ variant: "secondary", size: "lg", className: "w-full" })}>Masuk</Link>
        </div>
      </BottomSheet>
    </nav>
  );
}
