"use client";

// ============================================================
// LandingNavbar, navigasi landing page (menempel di atas saat scroll)
// Di bawah lg, link masuk ke panel yang dibuka tombol Menu.
// ============================================================

import { useState } from "react";
import Link from "next/link";
import LogoMark from "@/components/brand/LogoMark";
import { container, lpButton } from "./theme";
import { trackEvent } from "@/lib/analytics";

const NAV_LINKS = [
  { label: "Fitur",       href: "#fitur" },
  { label: "Asisten AI",  href: "#ai" },
  { label: "Harga",       href: "#harga" },
  { label: "Tanya jawab", href: "#faq" },
];

const trackSignup = () => trackEvent("cta_click", { posisi: "navbar", tujuan: "daftar" });

export default function LandingNavbar() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <header className="sticky top-0 z-50 bg-lp-forest text-lp-cream">
      <nav aria-label="Utama" className={`${container} flex items-center justify-between gap-5 py-3.5`}>
        <Link href="/" className="flex items-center gap-3 font-lp text-[23px] font-bold">
          <LogoMark size={38} title="" aria-hidden="true" />
          SiKasirAI
        </Link>

        <div className="hidden gap-8 lg:flex">
          {NAV_LINKS.map((l) => (
            <a key={l.href} href={l.href} className="py-3 font-medium transition-colors hover:text-lp-sun">{l.label}</a>
          ))}
        </div>

        <div className="hidden items-center gap-5 lg:flex">
          <Link href="/login" className="py-3 font-semibold transition-colors hover:text-lp-sun">Masuk</Link>
          <Link href="/register" onClick={trackSignup} className={lpButton("sun", "min-h-[46px] px-5 text-base")}>
            Mulai gratis
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls="landing-mobile-menu"
          className={`${lpButton("outlineLight", "min-h-[46px] px-[18px] text-base")} lg:hidden`}
        >
          {open ? "Tutup" : "Menu"}
        </button>
      </nav>

      <div id="landing-mobile-menu" hidden={!open} className="lg:hidden">
        <div className={`${container} flex flex-col pb-6 text-[19px]`}>
          {NAV_LINKS.map((l) => (
            <a key={l.href} href={l.href} onClick={close} className="py-3 font-medium">{l.label}</a>
          ))}
          <Link href="/login" onClick={close} className="py-3 font-semibold text-lp-sun">Masuk</Link>
          <Link href="/register" onClick={() => { trackSignup(); close(); }} className={`${lpButton("sun")} mt-3`}>
            Mulai gratis
          </Link>
        </div>
      </div>
    </header>
  );
}
