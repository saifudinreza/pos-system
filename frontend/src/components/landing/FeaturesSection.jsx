"use client";

// ============================================================
// FeaturesSection, fitur utama (#fitur)
//
// Kartu stok bisa dicoba: tombol "Jual 1 paket" mengurangi stok
// contoh supaya pengunjung melihat sendiri cara kerjanya.
// Semua angka di sini contoh, bukan data toko sungguhan.
// ============================================================

import { useState } from "react";
import { artUrl } from "@/lib/productArt";

const WEEK = [["Sen", 1.3], ["Sel", 1.45], ["Rab", 1.5], ["Kam", 1.6], ["Jum", 2.05], ["Sab", 2.6], ["Min", 2.2]];

const START = [
  { art: "kopisusu",   name: "Kopi Susu",  stock: 38, max: 40 },
  { art: "croissant",  name: "Croissant",  stock: 14, max: 20 },
  { art: "cappuccino", name: "Cappuccino", stock: 6,  max: 30 },
];

const MORE = [
  ["Banyak cara bayar", "Tunai dan QRIS toko di semua paket. E-wallet, Virtual Account, dan kartu kredit lewat Midtrans di paket Pro."],
  ["Shift dan kas harian", "Buka dan tutup shift, hitung uang fisik per pecahan, selisih kas terhitung otomatis."],
  ["Tetap jalan saat offline", "Transaksi tunai tersimpan di perangkat, lalu terkirim sendiri begitu internet kembali."],
];

function StockDemo() {
  const [sold, setSold] = useState(0);
  const rows = START.map((s) => ({ ...s, stock: s.stock - sold }));
  const empty = rows.some((r) => r.stock === 0);

  return (
    <div className="pic stk">
      <div>
        <header>
          <b>Stok hari ini</b>
          <button type="button" onClick={() => setSold(empty ? 0 : sold + 1)}>{empty ? "Isi ulang stok" : "Jual 1 paket"}</button>
        </header>
        <ul>
          {rows.map((r) => (
            <li key={r.name} className={r.stock < 6 ? "lo" : undefined}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={artUrl(r.art)} alt="" loading="lazy" />
              <div><b>{r.name}</b><div className="t"><i style={{ width: `${(r.stock / r.max) * 100}%` }} /></div></div>
              <div><strong>{r.stock}</strong>{r.stock === 0 ? "Habis" : r.stock < 6 ? "Menipis" : "Aman"}</div>
            </li>
          ))}
        </ul>
        <p aria-live="polite">
          {sold
            ? `${sold} paket terjual. Kopi Susu, Croissant, dan Cappuccino masing-masing berkurang ${sold}.`
            : "Coba tekan “Jual 1 paket” dan lihat stoknya berkurang."}
        </p>
      </div>
    </div>
  );
}

export default function FeaturesSection() {
  return (
    <section id="fitur">
      <div className="w">
        <div className="fh">
          <h2>Dari rak sampai struk, satu alur.</h2>
          <p>Kasir, stok, dan laporan saling terhubung, jadi kamu cukup mencatat sekali.</p>
        </div>

        <article className="f">
          <div className="pic">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/landing/struk.webp" loading="lazy" alt="Printer struk dan HP yang menampilkan struk digital" />
          </div>
          <div>
            <h3>Kasir cepat, struk langsung ke WhatsApp</h3>
            <p>Pilih produk, keranjang menghitung total dan PPN otomatis. Begitu lunas, struk digital terkirim ke WhatsApp pelanggan.</p>
          </div>
        </article>

        <article className="f">
          <StockDemo />
          <div>
            <h3>Stok berkurang sendiri tiap transaksi</h3>
            <p>Produk yang menipis dan habis langsung terlihat, lengkap dengan riwayat pergerakan stoknya.</p>
          </div>
        </article>

        <article className="f">
          <div className="pic rep">
            <div>
              <dl>
                <div><dt>Contoh penjualan minggu ini</dt><dd>Rp 12.700.000</dd></div>
                <div><dt>Laba kotor</dt><dd>Rp 5.080.000</dd></div>
              </dl>
              <div className="bars" role="img" aria-label="Contoh grafik penjualan harian, tertinggi hari Sabtu">
                {WEEK.map(([d, v]) => (
                  <span key={d} className={d === "Sab" ? "hi" : undefined}><i style={{ height: `${(v / 2.6) * 82}%` }} />{d}</span>
                ))}
              </div>
            </div>
          </div>
          <div>
            <h3>Laporan laba tanpa rekap manual</h3>
            <p>Penjualan, laba kotor, margin, dan stok dihitung otomatis dari transaksi. Unduh PDF atau Excel dengan paket Pro.</p>
          </div>
        </article>

        <ul className="more">
          {MORE.map(([t, d]) => <li key={t}><h3>{t}</h3><p>{d}</p></li>)}
        </ul>
      </div>
    </section>
  );
}
