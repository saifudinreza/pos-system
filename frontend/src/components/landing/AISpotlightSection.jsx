"use client";

// ============================================================
// AISpotlightSection, sorotan AI Assistant (#ai)
//
// Pengunjung memilih pertanyaan, jawabannya muncul sebagai gambar +
// kalimat. Pertanyaannya HANYA yang benar-benar bisa dijawab AI dari
// data yang dikirim backend (penjualan 3 periode, stok, forecast,
// produk yang sering dibeli bersama). Jangan tambah contoh yang
// datanya tidak ada, mis. jam ramai.
// ============================================================

import { useState } from "react";
import Link from "next/link";
import { trackEvent } from "@/lib/analytics";
import { artUrl } from "@/lib/productArt";

// eslint-disable-next-line @next/next/no-img-element
const Img = ({ art }) => <img src={artUrl(art)} alt="" loading="lazy" />;

const QA = [
  {
    q: "Produk apa yang paling laku minggu ini?",
    a: "Kopi Susu, 184 gelas, hampir dua kali Nasi Goreng di posisi kedua.",
    src: "Dibaca dari penjualan minggu ini",
    view: (
      <div className="pod">
        {[["nasigoreng", "Nasi Goreng", 96, 104], ["kopisusu", "Kopi Susu", 184, 178], ["donat", "Donat", 71, 76]].map(([art, n, v, h], i) => (
          <div key={n} className={i === 1 ? "one" : undefined}><Img art={art} /><p style={{ height: h }}><b>{v}</b>{n}</p></div>
        ))}
      </div>
    ),
  },
  {
    q: "Stok mana yang harus dibeli lagi?",
    a: "Cappuccino dulu, diperkirakan habis besok. Croissant masih cukup untuk tiga hari.",
    src: "Dibaca dari stok sekarang dan rata-rata penjualan harian",
    view: (
      <div className="run">
        {[["cappuccino", "Cappuccino", "Habis besok", 12, true], ["croissant", "Croissant", "3 hari lagi", 38], ["miegoreng", "Mie Goreng", "6 hari lagi", 72]].map(([art, n, t, w, urgent]) => (
          <div key={n} className={urgent ? "u" : undefined}>
            <Img art={art} />
            <span><p>{n}<span>{t}</span></p><u><i style={{ width: `${w}%` }} /></u></span>
          </div>
        ))}
      </div>
    ),
  },
  {
    q: "Ada saran biar untung naik?",
    a: "Jual Kopi Susu dan Croissant sebagai paket. Keduanya sering dibeli bersamaan.",
    src: "Dibaca dari produk yang sering ada di pesanan yang sama",
    view: (
      <div className="bun">
        <Img art="kopisusu" /><span className="plus" aria-hidden="true">+</span><Img art="croissant" />
        <div className="tag"><s>Rp 42.000</s><b>Rp 38.000</b>contoh harga paket</div>
      </div>
    ),
  },
];

export default function AISpotlightSection() {
  const [active, setActive] = useState(0);
  const { a, src, view } = QA[active];

  return (
    <section className="ai" id="ai">
      <div className="w">
        <div className="aih">
          <h2>Tanya tokomu, langsung dijawab.</h2>
          <p>AI Assistant membaca penjualan dan stok tokomu, lalu menunjukkan apa yang perlu dikerjakan.</p>
        </div>
        <div className="aib">
          <div className="ask" role="group" aria-label="Pilih pertanyaan">
            {QA.map((x, i) => (
              <button key={x.q} type="button" aria-pressed={i === active}
                onClick={(e) => { setActive(i); e.currentTarget.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" }); }}>
                {x.q}
              </button>
            ))}
          </div>
          <div className="ans">
            {/* key: animasi grafik diputar ulang tiap ganti pertanyaan */}
            <div className="viz" key={active}>{view}</div>
            <p className="say" aria-live="polite">{a}</p>
            <small>{src}</small>
          </div>
        </div>
        <div className="aif">
          <Link className="b d" href="/register" onClick={() => trackEvent("cta_click", { posisi: "ai", tujuan: "daftar" })}>
            Coba AI Assistant
          </Link>
          <span>Paket Free dapat 5 pertanyaan AI per bulan. Data di atas hanya contoh.</span>
        </div>
      </div>
    </section>
  );
}
