"use client";

// ============================================================
// HeroSection, bagian pertama landing page
//
// Atas: pesan utama dan tombol. Bawah: KasirDemo selebar halaman, kasir yang
// bisa dicoba langsung. Teks tampil tanpa animasi masuk supaya headline
// muncul secepat mungkin.
// ============================================================

import { useEffect, useState } from "react";
import Link from "next/link";
import KasirDemo from "./KasirDemo";
import DemoVideoModal from "./DemoVideoModal";
import { container, lpButton } from "./theme";
import { trackEvent } from "@/lib/analytics";

export default function HeroSection() {
  const [videoOpen, setVideoOpen] = useState(false);

  // Event funnel: pengunjung melihat landing page
  useEffect(() => {
    trackEvent("landing_view");
  }, []);

  return (
    <section className="bg-lp-forest text-lp-cream">
      <div className={`${container} pb-12 pt-8 lg:pb-8 lg:pt-12`}>
        <div className="grid gap-x-14 gap-y-6 lg:grid-cols-[1fr_370px] lg:items-end">
          <h1 className="font-lp text-[52px] font-extrabold leading-[0.94] tracking-[-0.035em] sm:text-[76px] lg:text-[54px] xl:text-[80px]">
            Tutup toko, <br className="hidden sm:block" />laporannya sudah jadi
          </h1>
          <div>
            <p className="max-w-[34em] text-lg leading-relaxed text-lp-mist">
              Aplikasi kasir yang mencatat penjualan, stok, dan laba sekaligus. Jalan di HP, tablet,
              atau laptop yang sudah kamu punya.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link
                href="/register"
                onClick={() => trackEvent("cta_click", { posisi: "hero", tujuan: "daftar" })}
                className={lpButton("sun")}
              >
                Mulai gratis
              </Link>
              <button
                type="button"
                onClick={() => {
                  trackEvent("cta_click", { posisi: "hero", tujuan: "demo" });
                  setVideoOpen(true);
                }}
                className={lpButton("outlineLight")}
              >
                Tonton video
              </button>
            </div>
          </div>
        </div>
        <div className="mt-10 border-t border-lp-line-dark pt-7 lg:mt-12">
          <KasirDemo />
        </div>
      </div>
      <DemoVideoModal open={videoOpen} onClose={() => setVideoOpen(false)} />
    </section>
  );
}
