"use client";

// ============================================================
// PricingSection, daftar paket harga (#harga)
//
// Toggle bulanan/tahunan + tabel perbandingan. Di HP kartu paket
// digeser menyamping (scroll snap), dimulai dari Pro.
// ============================================================

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, X } from "lucide-react";
import { trackEvent } from "@/lib/analytics";
import { waLink } from "@/lib/contact";

// Data paket harga, tiap objek = satu paket
// Harga harus sinkron dengan backend (SubscriptionController::PRICES)
const PLANS = [
  {
    name:        "Free",
    price:       { monthly: 0, yearly: 0 },
    description: "Gratis selamanya, bisa langsung dipakai toko kecil & warung untuk operasional harian.",
    highlighted: false,
    features:    [
      "Maks. 50 produk",
      "Transaksi tak terbatas",
      "Kasir & manajemen pesanan",
      "Pembayaran tunai & QRIS toko (manual)",
      "Shift & rekonsiliasi kas",
      "Laporan harian & bulanan",
      "5 prompt AI/bulan",
    ],
    missing:     ["Pembayaran digital otomatis (Midtrans)", "Export laporan PDF/Excel", "Kuota AI harian"],
    cta:         "Mulai Gratis",
    ctaHref:     "/register?plan=free",
  },
  {
    name:        "Pro",
    price:       { monthly: 129000, yearly: 1290000 },
    description: "Untuk bisnis berkembang yang butuh pembayaran digital & laporan lengkap.",
    highlighted: true,
    features:    [
      "Produk & kategori tidak terbatas",
      "Transaksi tak terbatas",
      "Laporan lengkap & export (PDF/Excel)",
      "AI Assistant 10× prompt/hari",
      "Pembayaran QRIS, e-wallet & transfer bank",
      "Support via WhatsApp & email",
    ],
    missing:     [],
    cta:         "Upgrade ke Pro",
    ctaHref:     "/register?plan=pro",
  },
  {
    name:        "Enterprise",
    price:       { monthly: 499000, yearly: 4990000 },
    description: "Untuk toko yang butuh kuota AI lebih besar. Ceritakan kebutuhanmu, kami bantu pilih paket yang pas.",
    highlighted: false,
    features:    [
      "Semua fitur Paket Pro",
      "AI Assistant 50× prompt/hari",
      "Konsultasi kebutuhan lewat WhatsApp",
    ],
    missing:     [],
    cta:         "Hubungi kami",
    ctaHref:     waLink("Halo, saya tertarik dengan paket Enterprise SiKasirAI."),
    external:    true,
  },
];

const formatRupiah = (num) => "Rp " + num.toLocaleString("id-ID");

// Tabel perbandingan singkat. SINKRONKAN dengan batas di backend
// (Controller::productReadLimits/categoryReadLimits, config/ai.php) dan PLANS di atas.
const COMPARE_ROWS = [
  { label: "Produk", free: "Hingga 50", pro: "Tak terbatas", ent: "Tak terbatas" },
  { label: "Kategori", free: "Hingga 15", pro: "Tak terbatas", ent: "Tak terbatas" },
  { label: "Pembayaran", free: "Tunai, QRIS toko (manual)", pro: "Tunai, QRIS, e-wallet, VA, kartu", ent: "Tunai, QRIS, e-wallet, VA, kartu" },
  { label: "Unduh laporan PDF/Excel", free: "Tidak", pro: "Ya", ent: "Ya" },
  { label: "Pertanyaan AI", free: "5 per bulan", pro: "10 per hari", ent: "50 per hari" },
];

/** PlanCard, satu kartu paket. billing: "monthly" | "yearly" */
function PlanCard({ plan, billing }) {
  const price = plan.price[billing];
  const isFree = plan.price.monthly === 0;
  const track = (extra) => trackEvent("cta_click", { posisi: "pricing", paket: plan.name.toLowerCase(), ...extra });

  return (
    <article className={`plan ${plan.highlighted ? "p" : ""}`}>
      <h3>{plan.name}</h3>
      <div>
        <div className="pr">
          {formatRupiah(price)} <small>{isFree ? "selamanya" : billing === "yearly" ? "/tahun" : "/bulan"}</small>
        </div>
        {!isFree && billing === "yearly" && (
          <div className="sv">
            Setara {formatRupiah(Math.round(price / 12))}/bulan, hemat {formatRupiah(plan.price.monthly * 12 - price)}
          </div>
        )}
      </div>
      <p>{plan.description}</p>
      <ul>
        {plan.features.map((f) => <li key={f}><Check size={18} aria-hidden="true" />{f}</li>)}
        {plan.missing.map((f) => <li key={f} className="no"><X size={18} aria-hidden="true" /><span><span className="sr-only">Tidak termasuk: </span>{f}</span></li>)}
      </ul>
      {plan.external ? (
        <a className="b o" href={plan.ctaHref} target="_blank" rel="noopener noreferrer"
          aria-label={`${plan.cta} lewat WhatsApp (membuka tab baru)`} onClick={() => track({ tujuan: "whatsapp" })}>
          {plan.cta}
        </a>
      ) : (
        <Link className="b o" href={plan.ctaHref} onClick={() => track()}>{plan.cta}</Link>
      )}
    </article>
  );
}

export default function PricingSection() {
  const [billing, setBilling] = useState("monthly");
  const rowRef = useRef(null);

  // HP: mulai dari kartu Pro di tengah, sisi Free & Enterprise terlihat mengintip
  useEffect(() => {
    const row = rowRef.current;
    const pro = row.children[1];
    if (row.scrollWidth > row.clientWidth) {
      row.scrollTo({ left: pro.offsetLeft - row.offsetLeft - (row.clientWidth - pro.clientWidth) / 2, behavior: "instant" });
    }
  }, []);

  return (
    <section id="harga">
      <div className="w">
        <div className="ph">
          <h2>Mulai gratis, naik saat perlu.</h2>
          <div className="seg" role="group" aria-label="Periode tagihan">
            <button type="button" aria-pressed={billing === "monthly"} onClick={() => setBilling("monthly")}>Bulanan</button>
            <button type="button" aria-pressed={billing === "yearly"} onClick={() => setBilling("yearly")}>Tahunan, hemat 2 bulan</button>
          </div>
        </div>

        <div className="plans" ref={rowRef}>
          {PLANS.map((p) => <PlanCard key={p.name} plan={p} billing={billing} />)}
        </div>

        <div className="cmp" tabIndex={0} role="region" aria-label="Tabel perbandingan paket">
          <table>
            <caption>Bandingkan paket</caption>
            <thead>
              <tr><th scope="col">Fitur</th><th scope="col">Free</th><th scope="col" className="pro">Pro</th><th scope="col">Enterprise</th></tr>
            </thead>
            <tbody>
              {COMPARE_ROWS.map((r) => (
                <tr key={r.label}><th scope="row">{r.label}</th><td>{r.free}</td><td className="pro">{r.pro}</td><td>{r.ent}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
