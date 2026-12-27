"use client";

// ============================================================
// HeroSection.jsx, layar pertama landing page
//
// Ilustrasi alur toko (stok → kasir → struk → pesanan siap) memenuhi
// layar di desktop; di HP gambar potret tampil di bawah teks.
// Tombol kedua membuka video demo.
// ============================================================

import { useEffect, useState } from "react";
import Link from "next/link";
import { Play } from "lucide-react";
import DemoVideoModal from "./DemoVideoModal";
import { trackEvent } from "@/lib/analytics";

export default function HeroSection() {
  const [videoOpen, setVideoOpen] = useState(false);

  // Event funnel: pengunjung melihat landing page
  useEffect(() => { trackEvent("landing_view"); }, []);

  return (
    <header className="hero">
      <picture>
        <source media="(max-width:860px)" srcSet="/landing/herom.webp" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/landing/hero.webp" fetchPriority="high"
          alt="Ilustrasi alur toko: stok barang masuk ke layar kasir, struk tercetak, struk digital tampil di HP, lalu pesanan siap di nampan" />
      </picture>
      <div className="w htxt">
        <h1>Kasir yang<br /><em>ngerti bisnis</em><br />kamu.</h1>
        <p>
          Bukan cuma catat angka: penjualan, stok, dan laporan langsung sinkron,
          plus asisten AI yang menjawab dalam Bahasa Indonesia.
        </p>
        <div className="cta">
          <Link className="b d" href="/register"
            onClick={() => trackEvent("cta_click", { posisi: "hero", tujuan: "daftar" })}>
            Mulai gratis
          </Link>
          <button type="button" className="b o"
            onClick={() => { trackEvent("cta_click", { posisi: "hero", tujuan: "demo" }); setVideoOpen(true); }}>
            <Play size={17} aria-hidden="true" /> Lihat demo kasir
          </button>
        </div>
        <ul className="facts">
          <li>Paket Free Rp 0, tanpa kartu kredit</li>
          <li>Struk otomatis ke WhatsApp</li>
          <li>Jalan di HP, tablet, dan laptop</li>
        </ul>
      </div>
      <DemoVideoModal open={videoOpen} onClose={() => setVideoOpen(false)} />
    </header>
  );
}
