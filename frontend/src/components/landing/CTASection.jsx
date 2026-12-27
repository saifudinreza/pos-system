"use client";

// ============================================================
// CTASection, ajakan terakhir sebelum footer: "nota" biaya untuk mulai,
// satu tombol utama, dan tautan Masuk untuk yang sudah punya akun.
// ============================================================

import Link from "next/link";
import { container, headingClass, lpButton } from "./theme";
import { trackEvent } from "@/lib/analytics";

const COSTS = [
  ["Biaya daftar", "0"],
  ["Paket Free, selamanya", "0"],
  ["Mesin kasir baru", "tidak perlu"],
  ["Kartu kredit", "tidak perlu"],
];

export default function CTASection() {
  return (
    <section className="bg-lp-forest text-lp-cream">
      <div className={`${container} grid gap-x-16 gap-y-10 py-16 lg:grid-cols-2 lg:py-28`}>
        <div>
          <h2 className={headingClass}>Besok buka toko, kasirnya sudah siap</h2>
          <p className="mt-5 max-w-[30em] text-lg text-lp-mist">Daftar, masukkan produk, buka shift, lalu mulai jualan.</p>
        </div>
        <div>
          <dl className="text-lg">
            {COSTS.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4 border-b border-lp-line-dark py-2.5">
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
            <div className="flex items-baseline justify-between gap-4 pb-6 pt-4 font-lp leading-tight text-[30px] font-extrabold lg:text-[44px]">
              <dt>Total</dt>
              <dd>Rp 0</dd>
            </div>
          </dl>
          <Link
            href="/register"
            onClick={() => trackEvent("cta_click", { posisi: "cta_akhir", tujuan: "daftar" })}
            className={`${lpButton("sun", "min-h-[60px] px-8 text-xl")} w-full`}
          >
            Mulai gratis
          </Link>
          <p className="mt-4 text-lp-mist">
            Sudah punya akun?{" "}
            <Link href="/login" className="font-semibold text-lp-sun underline underline-offset-4">Masuk</Link>
          </p>
        </div>
      </div>
    </section>
  );
}
