"use client";

// ============================================================
// PricingSection (#harga), tiga paket dengan toggle bulanan/tahunan
//
// Bentuknya satu tabel: baris ketiga kolom disejajarkan dengan CSS subgrid.
// Di HP kolom menjadi susunan ke bawah, jadi tidak perlu digeser.
// SINKRONKAN dengan backend: harga di SubscriptionController::PRICES,
// batas di Controller::productReadLimits/categoryReadLimits dan config/ai.php.
// ============================================================

import { useState } from "react";
import Link from "next/link";
import { container, headingClass, lpButton } from "./theme";
import { rupiah } from "./demoData";
import { trackEvent } from "@/lib/analytics";
import { waLink } from "@/lib/contact";

const SPEC_LABELS = ["Produk dan kategori", "Pembayaran", "Pertanyaan AI", "Laporan", "Bantuan"];

const PLANS = [
  {
    name: "Free",
    price: { monthly: 0, yearly: 0 },
    description: "Untuk warung dan toko kecil yang baru mulai.",
    specs: ["Hingga 50 produk, 15 kategori", "Tunai, QRIS toko (cek manual)", "5 per bulan", "Harian dan bulanan", "Tanya jawab di situs"],
    cta: "Mulai gratis",
    href: "/register?plan=free",
  },
  {
    name: "Pro",
    price: { monthly: 129000, yearly: 1290000 },
    description: "Untuk toko yang menerima pembayaran digital.",
    specs: ["Tanpa batas", "Tunai, QRIS, e-wallet, VA, kartu", "10 per hari", "Lengkap, unduh PDF dan Excel", "WhatsApp dan email"],
    cta: "Pilih Pro",
    href: "/register?plan=pro",
    highlighted: true,
  },
  {
    name: "Enterprise",
    price: { monthly: 499000, yearly: 4990000 },
    description: "Untuk toko yang butuh kuota AI lebih besar.",
    specs: ["Tanpa batas", "Tunai, QRIS, e-wallet, VA, kartu", "50 per hari", "Lengkap, unduh PDF dan Excel", "Konsultasi lewat WhatsApp"],
    cta: "Hubungi kami",
    href: waLink("Halo, saya tertarik dengan paket Enterprise SiKasirAI."),
    external: true,
  },
];

/** Keterangan di bawah harga. Tahunan ditagih sekali, jadi tampilkan setara per bulan. */
function priceNote(price, yearly) {
  if (price.monthly === 0) return "Selamanya, tanpa kartu kredit";
  if (!yearly) return "per bulan";
  return `per tahun, setara ${rupiah(Math.round(price.yearly / 12))} per bulan`;
}

function PlanColumn({ plan, yearly }) {
  const slug = plan.name.toLowerCase();
  const buttonClass = `${lpButton(plan.highlighted ? "sun" : "outlineDark")} w-full`;

  // 5 baris kepala + 5 baris SPEC_LABELS = 10 baris subgrid
  return (
    <article
      className={`grid border-t-2 border-lp-forest px-[18px] pb-4 pt-6 md:row-[span_10] md:grid-rows-subgrid md:border-l md:border-l-lp-line md:px-6 md:first:border-l-0 lg:px-8 ${
        plan.highlighted ? "bg-lp-sage" : ""
      }`}
    >
      <h3 className="font-lp text-[30px] font-extrabold leading-tight">{plan.name}</h3>
      <p className="mt-1 text-lp-body">{plan.description}</p>
      <p className="mt-6 font-lp text-[40px] font-extrabold leading-none tracking-[-0.02em] tabular-nums lg:text-[46px]">
        {rupiah(yearly ? plan.price.yearly : plan.price.monthly)}
      </p>
      <p className="mb-5 mt-2 text-[15px] text-lp-body">{priceNote(plan.price, yearly)}</p>
      <div className="mb-6">
        {plan.external ? (
          <a
            href={plan.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${plan.cta} lewat WhatsApp (membuka tab baru)`}
            onClick={() => trackEvent("cta_click", { posisi: "pricing", paket: slug, tujuan: "whatsapp" })}
            className={buttonClass}
          >
            {plan.cta}
          </a>
        ) : (
          <Link
            href={plan.href}
            onClick={() => trackEvent("cta_click", { posisi: "pricing", paket: slug })}
            className={buttonClass}
          >
            {plan.cta}
          </Link>
        )}
      </div>
      <dl className="contents">
        {SPEC_LABELS.map((label, i) => (
          <div key={label} className="border-t border-lp-line py-3">
            <dt className="text-[15px] text-lp-body">{label}</dt>
            <dd className="font-semibold">{plan.specs[i]}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

export default function PricingSection() {
  const [yearly, setYearly] = useState(false);

  return (
    <section id="harga" className="scroll-mt-20 bg-lp-paper">
      <div className={`${container} py-16 lg:py-28`}>
        <div className="mb-10 flex flex-wrap items-end justify-between gap-6 lg:mb-14">
          <h2 className={`${headingClass} max-w-[12em]`}>Mulai gratis, bayar saat tokomu butuh lebih</h2>
          <div role="group" aria-label="Periode bayar" className="flex rounded-[10px] border-2 border-lp-forest p-1">
            {[[false, "Bulanan"], [true, "Tahunan, hemat 2 bulan"]].map(([value, label]) => (
              <button
                key={label}
                type="button"
                onClick={() => setYearly(value)}
                aria-pressed={yearly === value}
                className={`min-h-[44px] rounded-[6px] px-3.5 font-semibold transition-colors sm:px-5 ${
                  yearly === value ? "bg-lp-forest text-lp-cream" : "hover:bg-lp-sage"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-y-9 md:grid-cols-3 md:gap-y-0 md:border-b-2 md:border-lp-forest">
          {PLANS.map((plan) => <PlanColumn key={plan.name} plan={plan} yearly={yearly} />)}
        </div>
        <p className="mt-6 max-w-[60em] text-lp-body">
          Transaksi tanpa batas di semua paket. Langganan dibayar lewat Midtrans per periode. Kami tidak
          pernah menarik uang otomatis dari kartu atau rekeningmu.
        </p>
      </div>
    </section>
  );
}
