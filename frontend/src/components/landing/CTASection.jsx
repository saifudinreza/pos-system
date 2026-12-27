"use client";

// CTASection, ajakan terakhir sebelum footer. State: videoOpen (modal video).

import { useState } from "react";
import Link from "next/link";
import { Play } from "lucide-react";
import DemoVideoModal from "./DemoVideoModal";
import { trackEvent } from "@/lib/analytics";

export default function CTASection() {
  const [videoOpen, setVideoOpen] = useState(false);

  return (
    <div className="akhir">
      <div className="w">
        <h2>Buka toko besok, lebih ringan.</h2>
        <p className="lead">
          Mulai dari paket Free, tanpa kartu kredit. Upgrade ke Pro kapan saja saat tokomu
          butuh pembayaran digital otomatis dan laporan lengkap.
        </p>
        <div className="cta">
          <Link className="b l" href="/register" onClick={() => trackEvent("cta_click", { posisi: "cta_akhir", tujuan: "daftar" })}>
            Mulai gratis
          </Link>
          <button type="button" className="b o"
            onClick={() => { trackEvent("cta_click", { posisi: "cta_akhir", tujuan: "demo" }); setVideoOpen(true); }}>
            <Play size={17} aria-hidden="true" /> Lihat demo
          </button>
        </div>
        <p className="in">Sudah punya akun? <Link href="/login">Masuk</Link></p>
      </div>
      <DemoVideoModal open={videoOpen} onClose={() => setVideoOpen(false)} />
    </div>
  );
}
