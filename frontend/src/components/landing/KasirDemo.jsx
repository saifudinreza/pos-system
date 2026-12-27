"use client";

// ============================================================
// KasirDemo, simulasi kasir di hero yang bisa dicoba pengunjung
//
// Ketuk produk -> struk dan PPN dihitung -> Bayar -> cap LUNAS.
// Semuanya di browser: tidak memanggil API dan tidak ada uang asli.
// Aturannya meniru /kasir: produk habis tidak bisa dipilih dan jumlah
// tidak bisa melebihi stok.
// ============================================================

import { useState } from "react";
import { PRODUCTS, ProductArt, TAX_RATE, angka, rupiah } from "./demoData";
import { trackEvent } from "@/lib/analytics";

const INITIAL_CART = { kopi: 2, teh: 2, nasi: 1 };

function Badge({ product, qty }) {
  let text, cls;
  if (product.stock === 0)     { text = "Habis"; cls = "bg-lp-forest text-lp-cream"; }
  else if (qty)                { text = `${qty}x`; cls = "bg-lp-sun text-lp-forest"; }
  else if (product.stock <= 5) { text = `Sisa ${product.stock}`; cls = "bg-lp-alert-soft text-lp-alert-dark"; }
  else return null;
  return <span className={`absolute top-2.5 right-2.5 rounded-[6px] px-2 py-0.5 text-sm font-bold ${cls}`}>{text}</span>;
}

const Row = ({ label, value, className = "" }) => (
  <div className={`flex justify-between gap-2 ${className}`}><span>{label}</span><span>{value}</span></div>
);

export default function KasirDemo() {
  const [cart, setCart] = useState(INITIAL_CART);
  const [paid, setPaid] = useState(false);

  const lines = PRODUCTS.filter((p) => cart[p.id]);
  const subtotal = lines.reduce((sum, p) => sum + p.price * cart[p.id], 0);
  const tax = Math.round(subtotal * TAX_RATE);
  const total = subtotal + tax;
  const empty = lines.length === 0;

  const add = (p) => {
    const current = paid ? {} : cart; // sesudah lunas, ketukan berikutnya memulai transaksi baru
    setCart({ ...current, [p.id]: Math.min((current[p.id] || 0) + 1, p.stock) });
    setPaid(false);
  };

  const pay = () => {
    if (paid) {
      setCart({});
      setPaid(false);
      return;
    }
    setPaid(true);
    trackEvent("hero_demo_pay");
  };

  return (
    <div className="grid items-start gap-9 lg:grid-cols-[1fr_370px] lg:gap-14">
      {/* Produk */}
      <div className="min-w-0">
        <div className="mb-3.5 flex flex-wrap items-baseline justify-between gap-x-4">
          <strong className="font-lp text-xl">Coba layani pelanggan</strong>
          <span className="text-[15px] text-lp-mist">Ketuk produk, lalu bayar di struknya</span>
        </div>
        <div className="grid grid-cols-2 gap-2.5 text-lp-forest sm:grid-cols-3">
          {PRODUCTS.map((p) => {
            const qty = paid ? 0 : cart[p.id] || 0;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => add(p)}
                disabled={p.stock === 0}
                className={`relative flex flex-col items-start gap-0.5 rounded-[10px] border-[3px] p-3 text-left transition-[transform,border-color] enabled:active:scale-[0.97] disabled:cursor-not-allowed lg:p-4 ${
                  p.stock === 0 ? "border-lp-line bg-lp-line" : qty ? "border-lp-sun bg-lp-paper" : "border-lp-paper bg-lp-paper enabled:hover:border-lp-line"
                }`}
              >
                <ProductArt art={p.art} />
                <span className="font-semibold leading-tight">{p.name}</span>
                <span className="text-[15px] text-lp-body">{rupiah(p.price)}</span>
                <Badge product={p} qty={qty} />
              </button>
            );
          })}
        </div>
        <p aria-live="polite" className="mt-3.5 max-w-[36em] text-[15px] text-lp-mist">
          {paid
            ? "Lunas. Di aplikasi aslinya, struk terkirim ke WhatsApp kalau nomor pelanggan diisi."
            : "Simulasi dengan toko contoh, tidak ada uang yang berpindah."}
        </p>
      </div>

      {/* Struk keluar dari mulut printer, ujungnya melewati batas hero di desktop */}
      <div className="relative z-10 min-w-0 lg:-mb-36">
        <div aria-hidden="true" className="h-4 rounded-full bg-lp-night" />
        <div className="lp-receipt mx-3 -mt-2 text-lp-forest">
          <div className="relative bg-lp-paper px-5 pb-4 pt-7 font-mono text-sm leading-normal">
            <p className="text-center text-base font-bold">KOPI SENJA</p>
            <p className="text-center text-lp-body">Kasir: Rina</p>
            <hr className="my-3 border-t-2 border-dashed border-lp-line" />
            <div className="flex min-h-[172px] flex-col gap-2">
              {lines.map((p) => (
                <div key={p.id} className="lp-print flex justify-between gap-2">
                  <span>
                    {p.name}
                    <span className="block text-lp-body">{cart[p.id]} x {angka(p.price)}</span>
                  </span>
                  <span>{angka(p.price * cart[p.id])}</span>
                </div>
              ))}
              {empty && <p className="text-lp-body">Belum ada barang. Ketuk produk untuk mulai.</p>}
            </div>
            <hr className="my-3 border-t-2 border-dashed border-lp-line" />
            <Row label="Subtotal" value={angka(subtotal)} />
            <Row label="PPN 11%" value={angka(tax)} />
            <Row label="Total" value={rupiah(total)} className="mt-1.5 text-xl font-bold" />

            {paid && (
              <span className="lp-stamp absolute left-1/2 top-[42%] rounded-[6px] border-4 border-lp-paid bg-lp-paper px-4 font-lp text-4xl font-extrabold text-lp-paid">
                LUNAS
              </span>
            )}

            <button
              type="button"
              onClick={pay}
              disabled={empty}
              className="mt-4 min-h-[50px] w-full rounded-[10px] bg-lp-forest font-lp text-[17px] font-bold text-lp-cream transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:bg-lp-line disabled:text-lp-body"
            >
              {paid ? "Transaksi baru" : empty ? "Bayar" : `Bayar ${rupiah(total)}`}
            </button>
            <p className="mt-3 text-center text-lp-body">Terima kasih, datang lagi ya</p>
          </div>
          <div aria-hidden="true" className="lp-receipt-edge" />
        </div>
      </div>
    </div>
  );
}
