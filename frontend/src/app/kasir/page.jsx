"use client";

// ============================================================
// KasirPage, Halaman Point of Sale (POS)
//
// Analogi: Ini seperti mesin kasir digital,
// kasir pilih produk → masuk keranjang → checkout → bayar via Midtrans.
//
// ALUR LENGKAP:
//   1. Halaman load → produk + kategori dibaca dari IndexedDB (lib/offline),
//      yang diunduh & disegarkan mesin sinkronisasi di kasir/layout.jsx
//   2. Kasir klik produk → produk masuk keranjang (cartStore.addItem)
//   3a. TUNAI / QRIS TOKO → handleManualCheckout(): order disimpan ke outbox
//       lalu dikirim ke POST /api/sync/orders (langsung kalau online, otomatis
//       saat koneksi kembali kalau offline). Lihat docs/offline-pwa-plan.md.
//   3b. DIGITAL (Midtrans, butuh internet) → handleDigitalCheckout():
//      a. Buat order:       POST /api/orders       → dapat order_id
//      b. Buat transaksi:   POST /api/transactions  → dapat snap_token Midtrans
//      c. Buka popup bayar: window.snap.pay(snapToken)
//      d. Setelah bayar:    Midtrans kirim webhook ke backend
//      e. Backend update:   order.status → paid, transaction.status → settlement
//
// STRUKTUR LAYOUT:
//   Desktop (lg+): grid produk (kiri) + keranjang yang selalu terlihat (kanan)
//   HP/tablet    : grid produk bisa ditarik untuk menyegarkan katalog, tombol
//                  keranjang mengambang, keranjang & semua dialog tampil sebagai
//                  lembar dari bawah (components/mobile/BottomSheet.jsx)
//
// State management:
//   - cartStore (Zustand): keranjang, persists selama sesi, tidak hilang saat navigate
//   - offlineStore (Zustand): status online/antrian, dari lib/offline/sync.js
//   - IndexedDB (Dexie, useLiveQuery): produk, kategori, outbox
//   - useState lokal: search, filter, modal, shift, dll
//
// Relasi:
//   - KasirPage → cartStore (tambah/kurangi/hapus item)
//   - KasirPage → lib/offline/sync (enqueueOrder, pushOutbox, pullCatalog)
//   - KasirPage → productService (panel kelola produk)
//   - KasirPage → orderService + transactionService (checkout Midtrans)
//   - KasirPage → window.snap (Midtrans Snap SDK untuk popup pembayaran)
// ============================================================

import { useState, useEffect, useMemo, useRef } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { Minus, Plus, ScanBarcode, Search, ShoppingBag, Trash2, X } from "lucide-react";
import BottomSheet         from "@/components/mobile/BottomSheet";
import PullToRefresh       from "@/components/mobile/PullToRefresh";
import SwipeRow            from "@/components/mobile/SwipeRow";
import ProductArt          from "@/components/ui/ProductArt";
import ArtPicker           from "@/components/ui/ArtPicker";
import CameraScanner       from "@/components/kasir/CameraScanner";
import { ParkSheet, ParkedList } from "@/components/kasir/ParkedOrders";
import { listParked, parkCart } from "@/lib/offline/parked";
import { createKeyBuffer, findBySku, pickScan } from "@/lib/barcode";
import { NOTES_MAX, PHONE_MAX, customerError } from "@/lib/customer";
import { neoButtonClass }  from "@/components/ui/NeoButton";
import { toast }           from "@/stores/toastStore";
import productService     from "@/services/productService";
import orderService       from "@/services/orderService";
import transactionService from "@/services/transactionService";
import shiftService       from "@/services/shiftService";
import useCartStore, { confirmDropKasbon } from "@/stores/cartStore";
import { EMPTY_CART, reconcileCart, saveCart } from "@/lib/cartStorage";
import useAuthStore       from "@/stores/authStore";
import authService        from "@/services/authService";
import { goToLogin }      from "@/lib/session";
import { cashSuggestions, formatCurrency, getErrorMessage, paymentMethodLabel, productErrors } from "@/lib/utils";
import { useDebounce }    from "@/hooks/useDebounce";
import useUpgradeModalStore from "@/stores/upgradeModalStore";
import { trackOnce }         from "@/lib/analytics";
import useOfflineStore       from "@/stores/offlineStore";
import { db, getMeta }       from "@/lib/offline/db";
import {
  enqueueOrder, pushOutbox, pullCatalog, getOutboxEntry,
  isNetworkError, isWithinShiftWindow, uuid,
} from "@/lib/offline/sync";

/** Kembalikan isi kolom sebelum diketik scanner, lewat event agar React ikut berubah. */
function restoreValue(field, value) {
  const proto = field.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

// ============================================================
// QuickProductPanel, Panel slide-over untuk kelola produk
//
// Kasir bisa tambah/edit/hapus produk langsung dari halaman kasir
// tanpa harus pergi ke menu Produk. Berguna saat ada produk baru
// saat sedang melayani pelanggan.
//
// Ada dua "mode":
//   editTarget === null  → tampilkan list produk (LIST VIEW)
//   editTarget === {}    → form tambah produk baru (FORM VIEW)
//   editTarget === {...} → form edit produk yang ada (FORM VIEW)
// ============================================================
// Tombol di kaki dialog
const BTN_MAIN  = neoButtonClass({ variant: "primary",   size: "lg", className: "flex-1 disabled:opacity-40 disabled:cursor-not-allowed" });
const BTN_PLAIN = neoButtonClass({ variant: "secondary", size: "lg", className: "flex-1" });

const EMPTY_PROD = {
  name: "", sku: "", price: "", stock: "", stock_alert: "5",
  category_id: "", is_active: true, image: null,
  art: undefined // undefined = tidak diubah, null = otomatis, teks = gambar pustaka
};

// ── CashPaymentModal, Input nominal tunai + hitung kembalian ──────────────
/**
 * CashPaymentModal, Modal pembayaran tunai: kasir memasukkan nominal uang
 * yang diterima, sistem menghitung kembalian (dan menolak tombol proses
 * kalau uang kurang). Ada tombol quick amount (uang pas, bulatkan ke 5rb, dst).
 * onConfirm(cashAmount) dipanggil setelah nominal cukup.
 * Isi lembar: di-mount hanya saat dibuka, jadi nominal selalu mulai kosong.
 */
function CashPaymentModal({ total, onConfirm, onClose }) {
  const [cashInput, setCashInput] = useState("");
  const cash    = parseFloat(cashInput) || 0;
  const change  = cash - total;
  const enough  = cash >= total;

  const QUICK = cashSuggestions(total);

  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto px-5 pb-5 space-y-4">
        <div className="flex justify-between items-baseline">
          <span className="text-brand-muted">Total</span>
          <span className="font-bold text-3xl font-mono tracking-tight">{formatCurrency(total)}</span>
        </div>
        <label className="block font-semibold text-sm">
          Uang diterima (Rp)
          <input
            type="number" inputMode="numeric"
            value={cashInput}
            onChange={(e) => setCashInput(e.target.value)}
            placeholder="0"
            className="mt-1.5 w-full h-14 px-4 !text-2xl font-bold font-mono border-2 border-brand-black bg-white text-right"
            autoFocus
          />
        </label>
        <div className="grid grid-cols-3 gap-2">
          {QUICK.map((amt) => (
            <button key={amt} type="button" onClick={() => setCashInput(String(amt))}
              className="min-h-[44px] text-sm font-semibold border-2 border-brand-black hover:bg-brand-sand">
              {amt === total ? "Uang pas" : formatCurrency(amt)}
            </button>
          ))}
        </div>
        {cash > 0 && (
          <div className={`flex justify-between text-lg font-bold p-3 rounded-xl ${enough ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>
            <span>{enough ? "Kembalian" : "Kurang"}</span>
            <span className="font-mono">{formatCurrency(Math.abs(change))}</span>
          </div>
        )}
      </div>
      <div className="shrink-0 border-t border-brand-black px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] flex gap-3">
        <button type="button" onClick={onClose} className={BTN_PLAIN}>Batal</button>
        <button type="button" onClick={() => enough && onConfirm(cash)} disabled={!enough} className={BTN_MAIN}>Selesaikan</button>
      </div>
    </>
  );
}

// ── QrisPaymentModal, Tampilkan QRIS toko + konfirmasi manual ─────────────
/**
 * QrisPaymentModal, pembayaran QRIS statis milik toko (tanpa Midtrans).
 * Tidak ada verifikasi otomatis, jadi kasir wajib mencentang bahwa uang
 * sudah masuk sebelum tombol konfirmasi aktif.
 * Di-mount hanya saat dibuka, jadi centangnya selalu mulai kosong.
 */
function QrisPaymentModal({ imageUrl, total, onClose, onConfirm }) {
  const [checked, setChecked] = useState(false);

  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto px-5 pb-4 space-y-3">
        <div className="flex justify-between items-baseline">
          <span className="text-brand-muted">Total</span>
          <span className="font-bold text-3xl font-mono tracking-tight">{formatCurrency(total)}</span>
        </div>
        {/* Latar selalu putih supaya QR mudah dipindai */}
        <div className="border-2 border-brand-black p-2" style={{ background: "#fff" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imageUrl} alt="QRIS toko" className="w-full max-h-[38vh] object-contain" />
        </div>
        <p className="text-sm text-center text-brand-muted">
          Minta pelanggan scan, lalu ketik nominal <b>{formatCurrency(total)}</b>.
        </p>
      </div>
      {/* Centang + tombol di luar area scroll, selalu terlihat di layar pendek */}
      <div className="shrink-0 border-t border-brand-black px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3">
        <label className="flex items-start gap-3 text-sm font-semibold rounded-xl bg-brand-cream p-3 cursor-pointer">
          <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-0.5" />
          <span>Saya sudah cek uang {formatCurrency(total)} masuk di aplikasi bank / e-wallet toko.</span>
        </label>
        <div className="flex gap-3">
          <button type="button" onClick={onClose} className={BTN_PLAIN}>Batal</button>
          <button type="button" onClick={onConfirm} disabled={!checked} className={BTN_MAIN}>Konfirmasi lunas</button>
        </div>
      </div>
    </>
  );
}

// ── ReceiptModal, Struk setelah pembayaran sukses ────────────────────────
/**
 * ReceiptModal, Struk digital setelah pembayaran sukses: tampilan struk,
 * tombol print (buka window terpisah + window.print()), dan kirim struk
 * via WhatsApp ke nomor customer (Fonnte, proxied lewat backend).
 */
function ReceiptModal({ isOpen, data, onClose }) {
  const [sending, setSending] = useState(false);
  if (!data) return null;

  /**
   * buildWhatsAppText, Susun teks struk berformat WhatsApp (bold via *).
   * Struk disusun baris demi baris supaya rapi di tampilan chat.
   */
  const buildWhatsAppText = () => {
    const SEP   = "━━━━━━━━━━━━━━━━━━━━";
    const store = data.store_name ?? "KasirAI";
    let t = "";

    t += `*${store}*\n`;
    t += `Struk Pembelian\n`;
    t += `${SEP}\n`;
    t += `No. Order  : *${data.order_number}*\n`;
    t += `Tanggal    : ${data.date}\n`;
    t += `Kasir      : ${data.kasir}\n`;
    t += `${SEP}\n`;
    data.items.forEach((i) => {
      t += `${i.name}\n`;
      t += `  ${i.quantity} x ${formatCurrency(i.price)} = ${formatCurrency(i.price * i.quantity)}\n`;
    });
    t += `${SEP}\n`;
    t += `Subtotal    : ${formatCurrency(data.subtotal)}\n`;
    if (data.discount > 0) t += `Diskon      : -${formatCurrency(data.discount)}\n`;
    if (data.tax > 0) t += `PPN 11%     : ${formatCurrency(data.tax)}\n`;
    t += `${SEP}\n`;
    t += `*TOTAL*      : *${formatCurrency(data.total)}*\n`;
    t += `${SEP}\n`;
    if (data.debt > 0) {
      t += `Pembayaran  : *KASBON (Belum lunas)*\n`;
      t += `Sisa utang  : *${formatCurrency(data.debt)}*\n`;
    } else {
      t += `Pembayaran  : ${data.payment_method} (Lunas)\n`;
      t += `Bayar       : ${formatCurrency(data.cash)}\n`;
    }
    if (data.change > 0) t += `Kembalian   : *${formatCurrency(data.change)}*\n`;
    t += `${SEP}\n`;
    t += `Terima kasih sudah berbelanja di ${store}.\n`;
    t += `Sampai jumpa lagi!`;

    return t;
  };

  /**
   * handlePrint, Cetak struk: buka jendela baru, tulis HTML struk polos
   * (monospace, mirip struk thermal), lalu auto window.print() + close.
   */
  const handlePrint = () => {
    const w = window.open("", "_blank", "width=420,height=700");
    const store = data.store_name ?? "KasirAI";
    const fmt = (n) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", minimumFractionDigits: 0 }).format(n);
    w.document.write(`<html><head><title>Struk ${data.order_number}</title>
      <style>body{font-family:monospace;font-size:12px;width:280px;padding:10px;margin:0 auto}
      .c{text-align:center}.b{font-weight:bold}.sep{border-top:1px dashed #000;margin:6px 0}
      .row{display:flex;justify-content:space-between}</style></head><body>
      <div class="c b" style="font-size:15px">${store}</div>
      <div class="c">Struk Pembelian</div>
      <div class="sep"></div>
      <div class="row"><span>Order</span><span>${data.order_number}</span></div>
      <div class="row"><span>Kasir</span><span>${data.kasir}</span></div>
      <div class="row"><span>Tgl</span><span>${data.date}</span></div>
      <div class="sep"></div>
      ${data.items.map((i) => `<div class="b">${i.name}</div><div class="row"><span style="padding-left:8px">${i.quantity} x ${fmt(i.price)}</span><span>${fmt(i.price * i.quantity)}</span></div>`).join("")}
      <div class="sep"></div>
      <div class="row"><span>Subtotal</span><span>${fmt(data.subtotal)}</span></div>
      ${data.discount > 0 ? `<div class="row"><span>Diskon</span><span>-${fmt(data.discount)}</span></div>` : ""}
      ${data.tax > 0 ? `<div class="row"><span>PPN 11%</span><span>${fmt(data.tax)}</span></div>` : ""}
      <div class="sep"></div>
      <div class="row b"><span>TOTAL</span><span>${fmt(data.total)}</span></div>
      <div class="sep"></div>
      ${data.debt > 0
        ? `<div class="c b">KASBON (Belum lunas)</div><div class="row b"><span>Sisa utang</span><span>${fmt(data.debt)}</span></div>`
        : `<div class="row"><span>Bayar (${data.payment_method})</span><span>${fmt(data.cash)}</span></div>`}
      ${data.change > 0 ? `<div class="row"><span>Kembalian</span><span class="b">${fmt(data.change)}</span></div>` : ""}
      <div class="sep"></div>
      <div class="c">Terima kasih sudah berbelanja di ${store}!</div>
      <div class="c">Sampai jumpa lagi.</div>
      <script>window.onload=function(){window.print();window.close()}</script>
      </body></html>`);
    w.document.close();
  };

  /**
   * handleWhatsApp, Kirim struk ke WhatsApp customer via endpoint proxy
   * /api/send-whatsapp (backend pegang token Fonnte, tidak pernah ke browser).
   * Nomor dinormalisasi: hanya digit, kosong → peringatan.
   */
  const handleWhatsApp = async () => {
    const phone = (data.customer_phone ?? "").replace(/\D/g, "");
    if (!phone) return toast("Nomor HP pelanggan belum diisi di kolom No. HP.", "error");

    setSending(true);
    try {
      const res = await fetch("/api/send-whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: phone, message: buildWhatsAppText() }),
      });
      const json = await res.json();
      if (json.status) {
        toast("Struk terkirim ke WhatsApp pelanggan.", "success");
      } else {
        toast("Gagal kirim: " + (json.reason ?? "Cek token Fonnte di server."), "error");
      }
    } catch (err) {
      toast("Gagal kirim WhatsApp: " + err.message, "error");
    } finally {
      setSending(false);
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen} onClose={onClose} title={data.debt > 0 ? "Tercatat sebagai kasbon" : "Pembayaran lunas"} size="sm"
      footer={
        <div className="space-y-2">
          <div className="flex gap-2">
            <button type="button" onClick={handlePrint} className={BTN_PLAIN}>Cetak</button>
            <button type="button" onClick={handleWhatsApp} disabled={sending} className={BTN_PLAIN + " disabled:opacity-50"}>
              {sending ? "Mengirim..." : "WhatsApp"}
            </button>
          </div>
          <button type="button" onClick={onClose} className={BTN_MAIN + " w-full"}>Transaksi baru</button>
        </div>
      }
    >
        <div className="text-sm space-y-1">
          <div className="text-center border-b-2 border-dashed border-brand-black/30 pb-3 mb-3">
            <p className="font-black text-base">{data.store_name ?? "KasirAI"}</p>
            <p className="text-xs text-brand-black/50">Struk Pembelian</p>
          </div>
          <div className="flex justify-between text-xs"><span>Order</span><span className="font-bold">{data.order_number}</span></div>
          {data.pending_sync && (
            <p className="text-[11px] font-sans font-semibold text-orange-700 bg-orange-50 border border-orange-300 px-2 py-1">
              Tersimpan di perangkat, dikirim ke server otomatis saat online. Nomor order sementara.
            </p>
          )}
          <div className="flex justify-between text-xs"><span>Kasir</span><span>{data.kasir}</span></div>
          <div className="flex justify-between text-xs"><span>Tgl</span><span>{data.date}</span></div>
          <div className="border-t border-dashed border-brand-black/30 my-2" />
          {data.items.map((item, i) => (
            <div key={i}>
              <p className="text-xs font-bold truncate">{item.name}</p>
              <div className="flex justify-between text-xs text-brand-black/60 pl-2">
                <span>{item.quantity} × {formatCurrency(item.price)}</span>
                <span className="font-bold">{formatCurrency(item.price * item.quantity)}</span>
              </div>
            </div>
          ))}
          <div className="border-t border-dashed border-brand-black/30 my-2" />
          <div className="flex justify-between text-xs"><span>Subtotal</span><span>{formatCurrency(data.subtotal)}</span></div>
          {data.discount > 0 && (
            <div className="flex justify-between text-xs"><span>Diskon</span><span>-{formatCurrency(data.discount)}</span></div>
          )}
          {data.tax > 0 && (
            <div className="flex justify-between text-xs text-brand-black/60"><span>PPN 11%</span><span>{formatCurrency(data.tax)}</span></div>
          )}
          <div className="border-t-2 border-brand-black mt-2 pt-2">
            <div className="flex justify-between font-black text-base"><span>TOTAL</span><span>{formatCurrency(data.total)}</span></div>
          </div>
          <div className="border-t border-dashed border-brand-black/30 my-2" />
          {data.debt > 0 ? (
            <>
              <p className="text-center font-black">KASBON (Belum lunas)</p>
              <div className="flex justify-between text-xs font-bold"><span>Sisa utang</span><span>{formatCurrency(data.debt)}</span></div>
            </>
          ) : (
            <div className="flex justify-between text-xs"><span>Bayar ({data.payment_method})</span><span>{formatCurrency(data.cash)}</span></div>
          )}
          {data.change > 0 && (
            <div className="flex justify-between text-xs font-black text-green-700">
              <span>Kembalian</span><span>{formatCurrency(data.change)}</span>
            </div>
          )}
          <div className="text-center mt-4 text-xs text-brand-black/50">
            Terima kasih sudah berbelanja di {data.store_name ?? "KasirAI"}!
            <br />Sampai jumpa lagi.
          </div>
        </div>
    </BottomSheet>
  );
}

/**
 * QuickProductPanel, Panel slide-over kelola produk dari halaman kasir.
 *
 * Tiga mode (editTarget):
 *   null → LIST VIEW (daftar produk + search) · {} → form tambah
 *   {id} → form edit produk yang ada
 *
 * Pencarian pakai useDebounce 400ms; produk yang disimpan/ dihapus
 * memicu onProductSaved() agar grid kasir ikut di-refresh.
 */
function QuickProductPanel({ isOpen, onClose, categories, onProductSaved }) {
  // ── State panel ──
  const [list,       setList]      = useState([]);     // daftar produk
  const [loading,    setLoading]   = useState(false);
  const [editTarget, setEditTarget] = useState(null);   // null=list, {}=baru, {id}=edit
  const [form,       setForm]      = useState(EMPTY_PROD);
  const [preview,    setPreview]   = useState(null);   // URL preview gambar yang dipilih
  const [saving,     setSaving]    = useState(false);
  const [formErr,    setFormErr]   = useState("");
  const [submitted,  setSubmitted] = useState(false); // pesan per kolom muncul setelah tekan Simpan
  const errors = submitted ? productErrors(form) : {};
  const errorText = (key) => errors[key] && <p className="text-xs font-semibold text-red-500">{errors[key]}</p>;
  const [search,     setSearch]    = useState("");
  // useDebounce: tunda request sampai user berhenti ketik 400ms
  const debouncedS = useDebounce(search, 400);

  // Ambil list produk dari API
  // Dependency: isOpen (hanya fetch kalau panel terbuka) + debouncedS (refresh saat search berubah)
  const loadList = async () => {
    setLoading(true);
    try {
      const res = await productService.getAll({ search: debouncedS || undefined, per_page: 30 });
      setList(res.data ?? []);
    } finally { setLoading(false); }
  };

  // useEffect: fetch list saat panel dibuka ATAU search berubah
  // editTarget === null: hanya refresh kalau sedang di mode list (bukan form)
  useEffect(() => { if (isOpen && editTarget === null) loadList(); }, [isOpen, debouncedS]);

  // ── Handlers panel ──
  // Buka form tambah produk baru
  const openNew = () => { setForm(EMPTY_PROD); setPreview(null); setEditTarget({}); setFormErr(""); setSubmitted(false); };

  // Buka form edit produk yang sudah ada
  // Pre-fill form dengan data produk yang dipilih
  const openEdit = (p) => {
    setForm({
      name: p.name, sku: p.sku ?? "", price: p.price,
      stock: p.stock, stock_alert: p.stock_alert ?? 5,
      category_id: p.category_id ?? p.category?.id ?? "",
      is_active: p.is_active, image: null, art: undefined
    });
    // Tampilkan preview gambar yang sudah ada (image_url sudah full URL dari backend)
    setPreview(p.image_url ?? null);
    setEditTarget(p);
    setFormErr("");
    setSubmitted(false);
  };

  // Kembali ke list dan refresh
  const backToList = () => { setEditTarget(null); setPreview(null); loadList(); };

  // Handle pilih gambar, buat URL preview lokal dari File object
  const handleImg = (f) => {
    setForm((p) => ({ ...p, image: f, art: undefined }));
    // URL.createObjectURL: buat URL sementara untuk preview gambar sebelum upload
    setPreview(URL.createObjectURL(f));
  };

  // Pakai gambar pustaka (null = otomatis dari nama); foto dilepas
  const handleArt = (art) => {
    setForm((p) => ({ ...p, image: null, art }));
    setPreview(null);
  };

  // Simpan produk (create atau update)
  const handleSave = async (e) => {
    e.preventDefault();
    setSubmitted(true); setFormErr("");
    if (Object.keys(productErrors(form)).length) return;
    setSaving(true);
    try {
      // Konversi string → number untuk field numerik
      const payload = {
        ...form,
        price:       Number(form.price),
        stock:       Number(form.stock),
        stock_alert: form.stock_alert === "" ? undefined : Number(form.stock_alert)
      };
      // Jika tidak ada gambar baru → hapus key image agar tidak kirim null ke backend
      if (!form.image) delete payload.image;
      // Stok yang tidak diubah tidak dikirim, supaya penjualan selagi form terbuka tidak tertimpa
      if (editTarget?.id && payload.stock === Number(editTarget.stock)) delete payload.stock;
      // Pilih create atau update berdasarkan editTarget
      if (editTarget?.id) await productService.update(editTarget.id, payload);
      else                await productService.create(payload);
      // Callback: refresh grid produk di halaman kasir utama
      onProductSaved?.();
      backToList();
    } catch (err) { setFormErr(getErrorMessage(err)); }
    finally { setSaving(false); }
  };

  // Hapus produk dengan konfirmasi
  const handleDelete = async (p) => {
    if (!confirm(`Hapus produk "${p.name}"?`)) return;
    try {
      await productService.delete(p.id);
      loadList();
      onProductSaved?.();
    } catch (err) { toast(getErrorMessage(err), "error"); }
  };

  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} label="Kelola produk" size="md" bare full below={1024}>
        <div className="px-5 pb-3 lg:pt-4 flex items-center justify-between gap-3 shrink-0">
          <h2 className="text-2xl">
            {editTarget === null ? "Kelola produk" : editTarget?.id ? "Edit produk" : "Tambah produk"}
          </h2>
          <button type="button" onClick={editTarget === null ? onClose : backToList}
            className="min-h-[44px] px-2 -mr-2 text-sm font-semibold text-brand-rust">
            {editTarget === null ? "Tutup" : "Kembali"}
          </button>
        </div>

        {/* ── LIST VIEW: tampilkan daftar produk ── */}
        {editTarget === null && (
          <>
            <div className="px-5 pb-3 border-b-2 border-brand-black flex gap-2 shrink-0">
              <input value={search} onChange={(e) => setSearch(e.target.value)} data-scan="keep"
                placeholder="Cari produk..." className="flex-1 px-3 py-2 text-sm border-2 border-brand-black outline-none focus:border-brand-yellow" style={{ boxShadow: "2px 2px 0 var(--shadow)" }} />
              <button onClick={openNew}
                className={neoButtonClass({ variant: "primary" })}>
                + Tambah
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-brand-black/10">
              {loading && list.length === 0 && Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="flex items-center gap-3 px-5 py-3">
                  <div className="skeleton w-11 h-11 shrink-0" />
                  <div className="flex-1 space-y-2"><div className="skeleton h-4 w-1/2" /><div className="skeleton h-3 w-1/3" /></div>
                </div>
              ))}
              {!loading && list.length === 0 && <p className="text-center py-8 text-sm text-brand-black/40">Tidak ada produk</p>}
              {list.map((p) => (
                <div key={p.id} className="flex items-center gap-3 px-4 py-3 hover:bg-brand-cream transition-colors">
                  <ProductArt src={p.image_url} art={p.art} name={p.name} category={p.category} className="w-11 h-11" />
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-sm truncate">{p.name}</p>
                    <p className="text-xs font-mono text-brand-black/50">{formatCurrency(p.price)} · stok: {p.stock}</p>
                  </div>
                  <div className="flex gap-1.5 shrink-0">
                    <button onClick={() => openEdit(p)}
                      className="min-h-[44px] px-3 text-sm font-semibold border-2 border-brand-black bg-white hover:bg-brand-sand">Edit</button>
                    <button onClick={() => handleDelete(p)}
                      className="min-h-[44px] px-3 text-sm font-semibold text-danger hover:bg-red-50 rounded-xl">Hapus</button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {/* ── FORM VIEW: form tambah/edit produk ── */}
        {editTarget !== null && (
          <form onSubmit={handleSave} noValidate className="flex-1 overflow-y-auto p-4 space-y-4">
            {formErr && <p className="text-sm text-red-600 font-semibold bg-red-50 p-3 border-2 border-red-300">{formErr}</p>}

            <ArtPicker
              name={form.name}
              category={categories.find((c) => String(c.id) === String(form.category_id)) ?? editTarget?.category}
              art={form.art === undefined ? editTarget?.art : form.art}
              photo={preview}
              onArt={handleArt}
              onFile={handleImg}
            />

            <div className="flex flex-col gap-1">
              <label className="text-sm font-bold">Nama Produk / Rasa *</label>
              <input required value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="Contoh: Es Teh Manis, Kopi Susu Gula Aren..."
                className="w-full px-3 py-2.5 text-sm border-2 border-brand-black outline-none focus:border-brand-yellow"
                style={{ boxShadow: "2px 2px 0 var(--shadow)" }} />
              {errorText("name")}
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-sm font-bold">Kode / SKU *</label>
              <input required value={form.sku} data-scan="keep" onChange={(e) => setForm((p) => ({ ...p, sku: e.target.value }))}
                placeholder="ETM-001"
                className="w-full px-3 py-2.5 text-sm border-2 border-brand-black outline-none focus:border-brand-yellow font-mono"
                style={{ boxShadow: "2px 2px 0 var(--shadow)" }} />
              {errorText("sku")}
            </div>

            {/* Harga dan stok dalam 2 kolom */}
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label className="text-sm font-bold">Harga (Rp) *</label>
                <input required type="number" min="0" value={form.price}
                  onChange={(e) => setForm((p) => ({ ...p, price: e.target.value }))}
                  placeholder="15000"
                  className="w-full px-3 py-2.5 text-sm border-2 border-brand-black outline-none focus:border-brand-yellow font-mono"
                  style={{ boxShadow: "2px 2px 0 var(--shadow)" }} />
                {errorText("price")}
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-sm font-bold">Stok *</label>
                <input required type="number" min="0" value={form.stock}
                  onChange={(e) => setForm((p) => ({ ...p, stock: e.target.value }))}
                  placeholder="50"
                  className="w-full px-3 py-2.5 text-sm border-2 border-brand-black outline-none focus:border-brand-yellow font-mono"
                  style={{ boxShadow: "2px 2px 0 var(--shadow)" }} />
                {errorText("stock")}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-sm font-bold">Kategori *</label>
              <select required value={form.category_id}
                onChange={(e) => setForm((p) => ({ ...p, category_id: e.target.value }))}
                className="w-full px-3 py-2.5 text-sm border-2 border-brand-black outline-none bg-white focus:border-brand-yellow"
                style={{ boxShadow: "2px 2px 0 var(--shadow)" }}>
                <option value="">-- Pilih Kategori --</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              {errorText("category_id")}
              {categories.length === 0 && <p className="text-xs text-brand-muted">Belum ada kategori. Buat dulu di menu Kategori.</p>}
            </div>

            {/* Toggle aktif/nonaktif */}
            <label className="flex items-center gap-3 cursor-pointer">
              <input type="checkbox" checked={form.is_active}
                onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))}
                className="w-4 h-4 border-2 border-brand-black" />
              <span className="text-sm font-bold">Produk aktif (tampil di kasir)</span>
            </label>

            <div className="flex gap-3 pt-2">
              <button type="button" onClick={backToList} className={BTN_PLAIN}>Batal</button>
              <button type="submit" disabled={saving} className={BTN_MAIN}>{saving ? "Menyimpan..." : "Simpan"}</button>
            </div>
          </form>
        )}
    </BottomSheet>
  );
}

// ============================================================
// ProductCard, Kartu produk di grid kasir
//
// Klik kartu → addItem(product) → masuk keranjang
// Produk stok 0 → disabled (tidak bisa diklik)
// Produk stok rendah (≤ stock_alert) → text stok oranye sebagai peringatan
// ============================================================
const ProductCard = ({ product, qty, onAdd }) => {
  const outOfStock = product.stock <= 0;
  const lowStock   = !outOfStock && product.stock <= (product.stock_alert ?? 5);

  return (
    <button
      type="button"
      onClick={() => onAdd(product)}
      disabled={outOfStock}
      className={`group relative flex flex-col rounded-[20px] px-3 sm:px-4 pt-[66px] sm:pt-[76px] pb-3 text-left transition-colors ${
        outOfStock ? "bg-brand-sand/50 text-brand-muted cursor-not-allowed"
          : qty ? "bg-brand-yellow shadow-lift" : "bg-white shadow-lift"
      }`}
    >
      <span className={`absolute inset-x-0 -top-14 sm:-top-[66px] h-[140px] sm:h-[160px] flex items-center justify-center pointer-events-none transition-transform duration-200 ${
        outOfStock ? "grayscale opacity-50" : "group-hover:-translate-y-1"
      }`}>
        <ProductArt src={product.image_url} art={product.art} name={product.name} category={product.category}
          className={product.image_url ? "w-[92px] h-[92px] sm:w-[104px] sm:h-[104px]" : "w-[140px] h-[140px] sm:w-[160px] sm:h-[160px]"} />
      </span>
      <span className="font-semibold leading-tight text-center min-h-[2.5em] flex items-center justify-center line-clamp-2">
        <span className="line-clamp-2">{product.name}</span>
      </span>
      <span className={`text-[13px] text-center mt-0.5 mb-2.5 ${
        qty ? "" : outOfStock || !lowStock ? "text-brand-muted" : "text-danger font-semibold"
      }`}>
        {outOfStock ? "Stok habis" : lowStock ? `Sisa ${product.stock}` : `Stok ${product.stock}`}
      </span>
      <span className="mt-auto flex items-center justify-between gap-1 min-h-[36px]">
        <span className="font-bold font-mono text-[15px] sm:text-base">{formatCurrency(product.price)}</span>
        {!outOfStock && (
          <span className={`w-9 h-9 shrink-0 rounded-full flex items-center justify-center font-bold text-sm ${qty ? "bg-white" : "bg-brand-black text-white"}`}>
            {qty || <Plus size={16} strokeWidth={2.5} aria-hidden="true" />}
          </span>
        )}
      </span>
    </button>
  );
};

// ============================================================
// CartItem, Satu baris item di keranjang
//
// Tombol +/- atau ketik angka untuk ubah quantity. Hapus: geser baris ke
// kiri (HP) atau tekan ikon tempat sampah.
// ============================================================
const CartItem = ({ item, product, onAdd, onRemove, onDelete, onSetQty }) => {
  const [draft, setDraft] = useState(null); // null = tidak sedang mengetik
  // Jumlah berubah selagi kolom fokus (mis. scan): angka yang diketik ikut diperbarui
  useEffect(() => { setDraft((d) => (d === null ? null : String(item.quantity))); }, [item.quantity]);

  /** Selesai mengetik: kosong = angka lama, 0 = hapus, melebihi stok = ditolak. */
  const commit = () => {
    setDraft(null);
    if (!draft) return;
    const qty = Number(draft);
    if (qty > item.stock) return toast(`Stok ${item.name} hanya ${item.stock}. Jumlah tidak diubah.`, "error");
    onSetQty(qty);
  };

  return (
  <SwipeRow onDelete={onDelete}>
    <div className="flex items-center gap-3 py-3">
      <ProductArt src={product?.image_url} art={product?.art} name={item.name} category={product?.category} className="w-[52px] h-[52px]" />
      <div className="flex-1 min-w-0">
        <div className="flex items-start gap-2">
          <p className="flex-1 min-w-0 font-semibold text-[15px] leading-snug line-clamp-2">{item.name}</p>
          <p className="font-bold font-mono text-[15px] text-brand-rust shrink-0">{formatCurrency(item.price * item.quantity)}</p>
        </div>
        <div className="flex items-center gap-1 mt-1">
          <button type="button" onClick={onRemove} aria-label={`Kurangi ${item.name}`}
            className="w-11 h-11 shrink-0 rounded-full bg-brand-cream hover:bg-brand-sand flex items-center justify-center"><Minus size={15} strokeWidth={2.5} /></button>
          <input type="text" inputMode="numeric" pattern="[0-9]*" enterKeyHint="done"
            aria-label={`Jumlah ${item.name}`}
            value={draft ?? item.quantity}
            onFocus={(e) => { setDraft(String(item.quantity)); e.target.select(); }}
            onChange={(e) => { if (/^\d*$/.test(e.target.value)) setDraft(e.target.value); }}
            onBlur={commit}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
            className="w-12 h-11 text-center font-semibold font-mono bg-white border border-brand-black rounded-lg" />
          <button type="button" onClick={onAdd} disabled={item.quantity >= item.stock} aria-label={`Tambah ${item.name}`}
            className="w-11 h-11 shrink-0 rounded-full bg-brand-cream hover:bg-brand-sand flex items-center justify-center disabled:opacity-40"><Plus size={15} strokeWidth={2.5} /></button>
          <button type="button" onClick={onDelete} aria-label={`Hapus ${item.name}`}
            className="w-11 h-11 shrink-0 ml-auto rounded-full text-brand-muted hover:text-danger hover:bg-red-50 flex items-center justify-center"><Trash2 size={16} /></button>
        </div>
      </div>
    </div>
  </SwipeRow>
  );
};

/** "01 Des 2026 23:00", dipakai untuk shift dari cache offline. */
const formatShiftTime = (d) =>
  `${d.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" })} ${d.toTimeString().slice(0, 5)}`;

// ── Pecahan Rupiah (lembar & koin) untuk kalkulator laci ──────
const RUPIAH = [100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100];

// ── DenominationCounter, hitung total uang laci dari rincian pecahan ──
/**
 * DenominationCounter, Input jumlah lembar/koin per pecahan Rupiah.
 * value: objek { "100000": qty, ... }; onChange(nextObj, total) dipanggil
 * setiap ada perubahan, total dihitung ulang dari seluruh pecahan.
 */
function DenominationCounter({ value, onChange }) {
  const counts = value || {};
  const setQty = (denom, raw) => {
    const n = Math.max(0, parseInt(raw, 10) || 0);
    const next = { ...counts };
    if (n === 0) delete next[denom];
    else next[denom] = n;
    const total = RUPIAH.reduce((s, d) => s + d * (next[d] || 0), 0);
    onChange(next, total);
  };

  return (
    <div className="border-2 border-brand-black divide-y divide-brand-black/10">
      {RUPIAH.map((d) => {
        const qty = counts[d] || 0;
        return (
          <div key={d} className="flex items-center gap-2 px-2.5 py-1.5 text-xs">
            <span className="w-[4.5rem] sm:w-20 font-mono font-bold shrink-0">{formatCurrency(d)}</span>
            <span className="hidden sm:inline text-brand-black/30">×</span>
            {/* Tombol −/+ hanya di mobile, supaya tidak perlu mengetik angka */}
            <div className="flex items-center gap-1">
              <button type="button" aria-label={`Kurangi ${formatCurrency(d)}`}
                onClick={() => setQty(d, qty - 1)} disabled={qty === 0}
                className="sm:hidden w-8 h-8 border-2 border-brand-black font-black text-base flex items-center justify-center active:bg-brand-yellow disabled:opacity-30">
                −
              </button>
              <input
                type="number" min="0" inputMode="numeric" value={qty || ""}
                onChange={(e) => setQty(d, e.target.value)}
                placeholder="0"
                className="w-10 sm:w-14 h-8 sm:h-auto text-center px-1 py-1 font-mono font-bold border-2 border-brand-black outline-none focus:border-brand-yellow"
              />
              <button type="button" aria-label={`Tambah ${formatCurrency(d)}`}
                onClick={() => setQty(d, qty + 1)}
                className="sm:hidden w-8 h-8 border-2 border-brand-black font-black text-base flex items-center justify-center active:bg-brand-yellow">
                +
              </button>
            </div>
            <span className="ml-auto font-mono font-black text-right">{formatCurrency(d * qty)}</span>
          </div>
        );
      })}
    </div>
  );
}

// ── ShiftOpenModal, Modal buka shift baru ──
/**
 * ShiftOpenModal, Form buka shift baru: nama shift (dengan preset Pagi/
 * Siang/Malam), jam mulai–selesai, rincian uang laci (modal awal), dan
 * catatan opsional. onConfirm(payload) dipanggil saat tombol "Buka Shift".
 */
function ShiftOpenModal({ isOpen, onClose, onConfirm, user }) {
  // ── State form ──
  const [shiftName, setShiftName] = useState("Pagi");
  const [startTime, setStartTime] = useState("07:00");
  const [endTime,   setEndTime]   = useState("16:00");
  const [denoms, setDenoms] = useState({});   // rincian pecahan modal awal
  const [total, setTotal] = useState(0);      // total modal awal (dari pecahan)
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  // Preset jam kerja umum, klik langsung mengisi nama + jam
  const SHIFT_PRESETS = [
    { label: "Pagi",  start: "07:00", end: "16:00" },
    { label: "Siang", start: "12:00", end: "21:00" },
    { label: "Malam", start: "17:00", end: "23:59" },
  ];

  /** applyPreset, Isi form dari preset shift (nama + jam mulai/selesai). */
  const applyPreset = (preset) => {
    setShiftName(preset.label);
    setStartTime(preset.start);
    setEndTime(preset.end);
  };

  /** reset, Kembalikan semua field ke nilai awal. */
  const reset = () => {
    setShiftName("Pagi"); setStartTime("07:00"); setEndTime("16:00");
    setDenoms({}); setTotal(0); setNote(""); setErr("");
  };

  /**
   * handleOpen, Validasi form lalu kirim payload buka shift ke backend.
   * opening_denominations hanya dikirim kalau ada rincian pecahan diisi.
   */
  const handleOpen = async () => {
    if (!shiftName.trim()) { setErr("Nama shift wajib diisi."); return; }
    if (!startTime || !endTime) { setErr("Jam mulai dan selesai wajib diisi."); return; }
    setLoading(true); setErr("");
    try {
      await onConfirm({
        shift_name: shiftName.trim(),
        start_time: startTime,
        end_time: endTime,
        opening_balance: total,
        opening_note: note || undefined,
        opening_denominations: Object.keys(denoms).length ? denoms : undefined,
      });
      reset();
    } catch (e) { setErr(getErrorMessage(e)); }
    finally { setLoading(false); }
  };

  const today = new Date().toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  return (
    <BottomSheet
      isOpen={isOpen} onClose={onClose} title="Buka shift" size="md"
      footer={
        <div className="flex gap-3">
          <button type="button" onClick={() => { reset(); onClose(); }} className={BTN_PLAIN}>Nanti</button>
          <button type="button" onClick={handleOpen} disabled={loading} className={BTN_MAIN}>{loading ? "Membuka..." : "Buka shift"}</button>
        </div>
      }
    >
        <div className="space-y-4">
          {/* 1. Identitas */}
          <div className="border-2 border-brand-black bg-brand-cream p-3 space-y-1.5 text-sm">
            <div className="flex justify-between"><span className="text-brand-black/60">Tanggal</span><span className="font-bold">{today}</span></div>
            <div className="flex justify-between"><span className="text-brand-black/60">Kasir Bertugas</span><span className="font-bold">{user?.name ?? "-"}</span></div>
          </div>

          {err && <p className="text-sm text-red-600 font-semibold bg-red-50 p-3 border-2 border-red-300">{err}</p>}

          {/* 2. Nama & Jam Shift */}
          <div className="space-y-3">
            <div>
              <label className="text-sm font-bold block mb-1">Nama Shift</label>
              <div className="flex gap-2 mb-2">
                {SHIFT_PRESETS.map(p => (
                  <button key={p.label} onClick={() => applyPreset(p)}
                    className={`px-3 py-1 text-xs font-black border-2 border-brand-black transition-colors ${shiftName === p.label ? "bg-brand-yellow" : "bg-white hover:bg-brand-cream"}`}
                    style={{ boxShadow: "1px 1px 0 var(--shadow)" }}>
                    {p.label}
                  </button>
                ))}
              </div>
              <input type="text" value={shiftName} onChange={e => setShiftName(e.target.value)}
                placeholder="Atau ketik nama shift..."
                className="w-full text-sm border-2 border-brand-black px-3 py-2 outline-none focus:border-brand-yellow"
                style={{ boxShadow: "1px 1px 0 var(--shadow)" }} />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-sm font-bold block mb-1">Jam Mulai</label>
                <input type="time" value={startTime} onChange={e => setStartTime(e.target.value)}
                  className="w-full text-sm border-2 border-brand-black px-3 py-2 outline-none focus:border-brand-yellow font-mono"
                  style={{ boxShadow: "1px 1px 0 var(--shadow)" }} />
              </div>
              <div>
                <label className="text-sm font-bold block mb-1">Jam Selesai</label>
                <input type="time" value={endTime} onChange={e => setEndTime(e.target.value)}
                  className="w-full text-sm border-2 border-brand-black px-3 py-2 outline-none focus:border-brand-yellow font-mono"
                  style={{ boxShadow: "1px 1px 0 var(--shadow)" }} />
              </div>
            </div>
            <p className="text-xs text-brand-black/50">Kasir hanya bisa diakses selama jam shift berlangsung.</p>
          </div>

          {/* 3. Modal Awal */}
          <div>
            <label className="text-sm font-bold block mb-1">Rincian Uang Laci (Modal Awal)</label>
            <DenominationCounter value={denoms} onChange={(d, t) => { setDenoms(d); setTotal(t); }} />
          </div>
          <div className="flex justify-between items-center py-3 px-4 border-2 border-brand-black bg-brand-yellow" style={{ boxShadow: "2px 2px 0 var(--shadow)" }}>
            <span className="font-black text-sm">TOTAL MODAL</span>
            <span className="font-black text-2xl font-mono">{formatCurrency(total)}</span>
          </div>

          {/* 4. Catatan */}
          <div>
            <label className="text-sm font-bold block mb-1">Catatan (opsional)</label>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2}
              placeholder="Misal: tukar uang receh Rp 50.000 di awal shift..."
              className="w-full text-sm border-2 border-brand-black px-3 py-2 outline-none focus:border-brand-yellow resize-none"
              style={{ boxShadow: "1px 1px 0 var(--shadow)" }} />
          </div>
        </div>

    </BottomSheet>
  );
}

// ── ShiftCloseModal, Modal tutup shift (klerek lengkap) ──────────────
/**
 * ShiftCloseModal, Form penutupan shift: kasir mencatat saldo fisik laci
 * (rincian pecahan), pengeluaran kas kecil, dan verifikasi. Sistem menghitung
 * selisih = uang fisik − (Modal Awal + Penjualan Tunai − Kas Kecil).
 * onConfirm(payload) → backend; error ditampilkan bila pencatatan ditolak
 * (mis. masih ada transaksi belum sinkron).
 */
function ShiftCloseModal({ isOpen, shift, report, user, onClose, onConfirm }) {
  const [closingDenoms, setClosingDenoms] = useState({});
  const [closingTotal, setClosingTotal] = useState(0);   // = saldo fisik laci
  const [pettyCash, setPettyCash] = useState("");
  const [pettyNote, setPettyNote] = useState("");
  const [notes, setNotes] = useState("");
  const [verifiedBy, setVerifiedBy] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  if (!shift) return null;

  const cashReport = report?.cash_summary;
  const sales      = report?.sales_summary;
  const groups     = report?.payment_groups;

  const openingBalance = cashReport?.opening_balance ?? 0;
  const cashSales      = cashReport?.cash_sales ?? 0;
  const petty          = parseFloat(pettyCash) || 0;
  const debtCash       = cashReport?.debt_cash ?? 0; // cicilan kasbon tunai

  // Uang tunai seharusnya = Modal Awal + Penjualan Tunai − Pengeluaran Kas Kecil
  const expected = openingBalance + cashSales + debtCash - petty;
  // Selisih = uang fisik − seharusnya  (minus = kurang/shortage, plus = lebih/overage)
  const variance = closingTotal - expected;

  /** reset, Kosongkan semua field setelah sukses / saat ditutup. */
  const reset = () => {
    setClosingDenoms({}); setClosingTotal(0); setPettyCash(""); setPettyNote("");
    setNotes(""); setVerifiedBy(""); setErr("");
  };

  /**
   * handleClose, Kirim data penutupan ke backend. Field kosong dikirim
   * sebagai undefined (backend menerapkan default-nya sendiri).
   */
  const handleClose = async () => {
    setLoading(true); setErr("");
    try {
      await onConfirm({
        closing_balance: closingTotal,
        closing_denominations: Object.keys(closingDenoms).length ? closingDenoms : undefined,
        petty_cash: petty || undefined,
        petty_cash_note: pettyNote || undefined,
        notes: notes || undefined,
        verified_by: verifiedBy || undefined,
      });
      reset();
    } catch (e) { setErr(getErrorMessage(e)); }
    finally { setLoading(false); }
  };

  const closeTime = new Date().toLocaleString("id-ID");

  return (
    <BottomSheet
      isOpen={isOpen} onClose={onClose} title={`Tutup shift ${shift.shift_name}`} size="lg"
      footer={
        <div className="flex gap-3">
          <button type="button" onClick={onClose} className={BTN_PLAIN}>Kembali</button>
          <button type="button" onClick={handleClose} disabled={loading} className={BTN_MAIN}>{loading ? "Menutup..." : "Tutup shift"}</button>
        </div>
      }
    >
        <div className="space-y-5">
          {/* 1. Informasi Dasar & Identitas */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            <div className="p-3 bg-brand-cream border-2 border-brand-black">
              <p className="text-[10px] font-bold text-brand-black/50 uppercase tracking-wider">Dibuka</p>
              <p className="font-black font-mono text-xs">{shift.opened_at}</p>
            </div>
            <div className="p-3 bg-brand-cream border-2 border-brand-black">
              <p className="text-[10px] font-bold text-brand-black/50 uppercase tracking-wider">Ditutup</p>
              <p className="font-black font-mono text-xs">{closeTime}</p>
            </div>
            <div className="p-3 bg-brand-cream border-2 border-brand-black">
              <p className="text-[10px] font-bold text-brand-black/50 uppercase tracking-wider">Shift</p>
              <p className="font-black">{shift.shift_name} <span className="text-brand-black/40 font-mono">#{shift.shift_number}</span></p>
            </div>
            <div className="p-3 bg-brand-cream border-2 border-brand-black">
              <p className="text-[10px] font-bold text-brand-black/50 uppercase tracking-wider">Dibuka oleh</p>
              <p className="font-black text-xs">{shift.user?.name ?? "-"}</p>
            </div>
          </div>

          {/* 2. Ringkasan Penjualan (Sales Summary) */}
          {sales && (
            <div className="border-2 border-brand-black">
              <div className="px-4 py-2 bg-brand-black text-white"><p className="font-bold text-xs uppercase">Ringkasan Penjualan</p></div>
              <div className="p-4 space-y-2 text-sm">
                <div className="flex justify-between"><span>Penjualan Kotor (sebelum PPN)</span><span className="font-mono font-bold">{formatCurrency(sales.gross_sales)}</span></div>
                {Number(sales.discount) > 0 && (
                  <div className="flex justify-between"><span>Diskon</span><span className="font-mono font-bold">-{formatCurrency(sales.discount)}</span></div>
                )}
                {Number(sales.tax) > 0 && (
                  <div className="flex justify-between"><span>PPN 11%</span><span className="font-mono font-bold">{formatCurrency(sales.tax)}</span></div>
                )}
                <div className="flex justify-between border-t-2 border-brand-black pt-2 font-black"><span>Penjualan Bersih</span><span className="font-mono">{formatCurrency(sales.net_sales)}</span></div>
                {sales.void_count > 0 && (
                  <div className="flex justify-between text-brand-black/50 text-xs pt-1">
                    <span>Transaksi dibatalkan (void)</span>
                    <span className="font-mono">{sales.void_count} tx · {formatCurrency(sales.void_amount)}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 3. Metode Pembayaran (Tunai vs Non-Tunai) */}
          {groups && (
            <div>
              <p className="text-sm font-bold mb-2">Metode Pembayaran</p>
              <div className="grid grid-cols-2 gap-2 mb-2">
                <div className="p-3 border-2 border-brand-black bg-white text-center" style={{ boxShadow: "2px 2px 0 var(--shadow)" }}>
                  <p className="text-[10px] font-bold text-brand-black/50 uppercase">Tunai</p>
                  <p className="font-black font-mono">{formatCurrency(groups.cash)}</p>
                </div>
                <div className="p-3 border-2 border-brand-black bg-white text-center" style={{ boxShadow: "2px 2px 0 var(--shadow)" }}>
                  <p className="text-[10px] font-bold text-brand-black/50 uppercase">Non-Tunai</p>
                  <p className="font-black font-mono">{formatCurrency(groups.non_cash)}</p>
                </div>
              </div>
              {groups.kasbon > 0 && (
                <div className="flex justify-between p-3 border-2 border-brand-black bg-white mb-2 text-sm">
                  <span>Kasbon (belum jadi uang)</span>
                  <span className="font-black font-mono">{formatCurrency(groups.kasbon)}</span>
                </div>
              )}
              {report?.payment_breakdown?.length > 0 && (
                <div className="border-2 border-brand-black divide-y divide-brand-black/10">
                  {report.payment_breakdown.map((p, i) => (
                    <div key={i} className="flex justify-between px-3 py-1.5 text-xs">
                      <span className="font-semibold">{paymentMethodLabel(p.method)}</span>
                      <div className="text-right">
                        <span className="font-black font-mono">{formatCurrency(p.total)}</span>
                        <span className="text-brand-black/40 ml-2">({p.count} tx)</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 4. Perhitungan Uang Tunai Fisik (Cash Counting) */}
          <div>
            <p className="text-sm font-bold mb-2">Hitung Uang Fisik di Laci</p>
            <DenominationCounter value={closingDenoms} onChange={(d, t) => { setClosingDenoms(d); setClosingTotal(t); }} />
            <div className="flex justify-between items-center py-2.5 px-4 border-2 border-brand-black bg-brand-yellow mt-2" style={{ boxShadow: "2px 2px 0 var(--shadow)" }}>
              <span className="font-black text-sm">SALDO FISIK (LACI)</span>
              <span className="font-black text-xl font-mono">{formatCurrency(closingTotal)}</span>
            </div>
          </div>

          {/* Petty cash, pengeluaran kas kecil */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-sm font-bold block mb-1">Pengeluaran Kas Kecil (Rp)</label>
              <input type="number" min="0" value={pettyCash} onChange={(e) => setPettyCash(e.target.value)}
                placeholder="0"
                className="w-full text-right px-3 py-2 font-black font-mono border-2 border-brand-black outline-none focus:border-brand-yellow text-sm"
                style={{ boxShadow: "1px 1px 0 var(--shadow)" }} />
            </div>
            <div>
              <label className="text-sm font-bold block mb-1">Catatan Pengeluaran</label>
              <input value={pettyNote} onChange={(e) => setPettyNote(e.target.value)}
                placeholder="Misal: beli lakban, bayar kurir"
                className="w-full px-3 py-2 text-sm border-2 border-brand-black outline-none focus:border-brand-yellow"
                style={{ boxShadow: "1px 1px 0 var(--shadow)" }} />
            </div>
          </div>

          {/* 5. Rekonsiliasi & Selisih (Variance) */}
          <div className="border-2 border-brand-black bg-brand-cream">
            <div className="px-4 py-2 bg-brand-black text-white"><p className="font-bold text-xs uppercase">Rekonsiliasi Kas</p></div>
            <div className="p-4 space-y-2 text-sm">
              <div className="flex justify-between"><span>Modal Awal</span><span className="font-mono font-bold">{formatCurrency(openingBalance)}</span></div>
              <div className="flex justify-between"><span>+ Penjualan Tunai</span><span className="font-mono font-bold">{formatCurrency(cashSales)}</span></div>
              {debtCash > 0 && (
                <div className="flex justify-between"><span>+ Cicilan Kasbon Tunai</span><span className="font-mono font-bold">{formatCurrency(debtCash)}</span></div>
              )}
              <div className="flex justify-between"><span>− Pengeluaran Kas Kecil</span><span className="font-mono font-bold">{formatCurrency(petty)}</span></div>
              <div className="flex justify-between border-t-2 border-brand-black pt-2 font-black"><span>Uang Tunai Seharusnya</span><span className="font-mono">{formatCurrency(expected)}</span></div>
              <div className="flex justify-between"><span>Uang Fisik di Laci</span><span className="font-mono font-bold">{formatCurrency(closingTotal)}</span></div>
              {closingTotal > 0 && (
                <div className={`flex justify-between font-black text-base p-3 border-2 mt-2 ${
                  variance === 0
                    ? "bg-green-50 border-green-400 text-green-700"
                    : Math.abs(variance) < 1000
                    ? "bg-yellow-50 border-yellow-400 text-yellow-700"
                    : "bg-red-50 border-red-400 text-red-700"
                }`}>
                  <span>SELISIH {variance === 0 ? "(PAS)" : variance > 0 ? "(LEBIH)" : "(KURANG)"}</span>
                  <span className="font-mono">{formatCurrency(variance)}</span>
                </div>
              )}
            </div>
          </div>

          {/* 6. Validasi (Otorisasi) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 border-2 border-brand-black bg-white">
              <p className="text-[10px] font-bold text-brand-black/50 uppercase tracking-wider">Ditutup oleh</p>
              <p className="font-black text-sm mt-0.5">{user?.name ?? "-"}</p>
            </div>
            <div>
              <label className="text-sm font-bold block mb-1">Diverifikasi oleh (Supervisor)</label>
              <input value={verifiedBy} onChange={(e) => setVerifiedBy(e.target.value)}
                placeholder="Nama supervisor (opsional)"
                className="w-full px-3 py-2 text-sm border-2 border-brand-black outline-none focus:border-brand-yellow"
                style={{ boxShadow: "1px 1px 0 var(--shadow)" }} />
            </div>
          </div>

          {/* Catatan umum */}
          <div>
            <label className="text-sm font-bold block mb-1">Catatan Shift (opsional)</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)}
              placeholder="Catatan untuk shift ini..."
              rows={2}
              className="w-full text-sm border-2 border-brand-black px-3 py-2 outline-none focus:border-brand-yellow resize-none"
              style={{ boxShadow: "1px 1px 0 var(--shadow)" }} />
          </div>

          {err && <p className="text-sm text-red-600 font-semibold bg-red-50 p-3 border-2 border-red-300">{err}</p>}

          {/* Recent Orders */}
          {report?.orders && report.orders.length > 0 && (
            <div>
              <p className="text-sm font-bold mb-2">Riwayat Transaksi ({report.orders.length})</p>
              <div className="max-h-48 overflow-y-auto border-2 border-brand-black scrollbar-thin">
                <table className="w-full text-xs">
                  <thead className="bg-brand-black text-white sticky top-0">
                    <tr>
                      <th className="text-left px-2 py-1.5">Order</th>
                      <th className="text-left px-2 py-1.5">Item</th>
                      <th className="text-left px-2 py-1.5">Metode</th>
                      <th className="text-right px-2 py-1.5">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-brand-black/10">
                    {report.orders.map((o) => (
                      <tr key={o.id} className="hover:bg-brand-cream">
                        <td className="px-2 py-1.5 font-mono font-bold">{o.order_number}</td>
                        <td className="px-2 py-1.5">{o.item_count}</td>
                        <td className="px-2 py-1.5">{o.payment_method ? paymentMethodLabel(o.payment_method) : "-"}</td>
                        <td className="px-2 py-1.5 text-right font-mono font-bold">{formatCurrency(o.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

    </BottomSheet>
  );
}

// ── ShiftHistoryModal, Riwayat shift ─────────────────────────
/**
 * ShiftHistoryModal, Daftar riwayat shift tenant (nama, jam, order, total).
 * Klik salah satu shift → onSelectShift(shift) untuk membuka detailnya.
 */
function ShiftHistoryModal({ isOpen, onClose, shifts, onSelectShift }) {
  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} title="Riwayat shift" size="md">
        <div className="divide-y divide-brand-black/60 -mx-5">
          {shifts.length === 0 ? (
            <p className="text-center py-8 text-sm text-brand-black/40">Belum ada riwayat shift.</p>
          ) : (
            shifts.map((s) => (
              <button key={s.id} onClick={() => onSelectShift(s)}
                className="w-full text-left px-5 py-3.5 rounded-none hover:bg-brand-cream transition-colors">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-black text-sm">{s.shift_name}</span>
                    <span className={`ml-2 text-[10px] font-black px-1.5 py-0.5 ${
                      s.status === "open" ? "bg-green-100 text-green-700 border border-green-300" : "bg-gray-100 text-gray-500 border border-gray-300"
                    }`}>
                      {s.status === "open" ? "AKTIF" : "TUTUP"}
                    </span>
                  </div>
                  <span className="text-xs font-mono text-brand-black/40">{s.opened_at}</span>
                </div>
                <div className="flex gap-4 mt-1 text-xs text-brand-black/60">
                  <span>Order: <strong>{s.order_count}</strong></span>
                  <span>Penjualan: <strong>{formatCurrency(s.total_sales)}</strong></span>
                </div>
              </button>
            ))
          )}
        </div>
    </BottomSheet>
  );
}

// ============================================================
// KasirPage, Komponen utama halaman kasir
// ============================================================
export default function KasirPage() {
  const [selCategory, setSelCategory] = useState("");      // kategori yang dipilih ("" = semua)
  const [search,      setSearch]      = useState("");      // teks pencarian
  const [paying,        setPaying]      = useState(false);   // loading proses checkout
  const [cartVisible,  setCartVisible] = useState(false);   // tampilkan keranjang di mobile
  const [prodPanel,    setProdPanel]   = useState(false);   // tampilkan panel kelola produk
  const [method,       setMethod]      = useState("cash");  // cash | qris | digital
  const [cashModal,    setCashModal]   = useState(false);   // modal bayar tunai
  const [qrisModal, setQrisModal] = useState(false); // modal QRIS toko
  const [receiptData,  setReceiptData] = useState(null);    // data struk setelah bayar
  const [receiptOpen,  setReceiptOpen] = useState(false);   // tampilkan struk

  // ── Shift State ──
  const [currentShift,     setCurrentShift]     = useState(null);
  const [shiftWithinWindow, setShiftWithinWindow] = useState(true);
  const [shiftLoading,     setShiftLoading]     = useState(true);
  const [shiftOpenModal, setShiftOpenModal] = useState(false);
  const [shiftCloseModal, setShiftCloseModal] = useState(false);
  const [shiftReport,   setShiftReport]   = useState(null);
  const [shiftHistory,   setShiftHistory]  = useState([]);
  const [shiftHistoryModal, setShiftHistoryModal] = useState(false);
  const [closeReportLoading, setCloseReportLoading] = useState(false);

  // useDebounce: tunda request pencarian sampai 400ms setelah user berhenti ketik
  // Tanpa ini, setiap keystroke langsung kirim request API (spam)
  const debouncedSearch = useDebounce(search, 400);

  // Ambil fungsi dan data dari cartStore (Zustand)
  // Destructuring langsung dari store, semua ini reaktif
  const { items, addItem, removeItem, deleteItem, setQuantity, getSubtotal, getTaxRate, getTax, getTotal, getTotals, getDiscount, discount, setDiscount, clearCart, getOrderPayload, notes, setNotes, customerPhone, setCustomerPhone, kasbonPending } = useCartStore();
  const undo = useCartStore((s) => s.undo);
  const undoRemove = useCartStore((s) => s.undoRemove);
  const user = useAuthStore((s) => s.user);

  // ── Katalog dari IndexedDB (lib/offline), bukan langsung dari API ──
  // Diisi & disegarkan oleh mesin sinkronisasi di kasir/layout.jsx, jadi grid
  // tetap jalan saat offline dan stok ikut berkurang oleh transaksi offline.
  const online       = useOfflineStore((st) => st.online);
  const catalogReady = useOfflineStore((st) => st.catalogReady);
  const allProducts  = useLiveQuery(() => db.products.toArray(), [], undefined);
  const categories   = useLiveQuery(() => db.categories.orderBy("name").toArray(), [], []);
  const isLoading    = allProducts === undefined || (!catalogReady && allProducts.length === 0 && online);

  // Filter kategori & pencarian di perangkat (setara filter API lama:
  // nama/SKU mengandung kata kunci, urut produk terbaru dulu)
  const products = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return (allProducts ?? [])
      .filter((p) => !selCategory || String(p.category_id) === selCategory)
      .filter((p) => !q || p.name.toLowerCase().includes(q) || (p.sku ?? "").toLowerCase().includes(q))
      .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""));
  }, [allProducts, selCategory, debouncedSearch]);

  // Kolom diskon hanya muncul kalau server sudah mendukungnya (dari katalog)
  const discountSupported = useLiveQuery(() => getMeta("discount_supported"), []);
  useEffect(() => {
    if (discountSupported === false && discount) {
      setDiscount(null);
      toast("Diskon belum bisa dipakai, diskon dihapus.", "error");
    }
  }, [discountSupported, discount]);
  const discountError = getTotals().discountError;
  // Server lama tidak mengenal kasbon: tombolnya tidak ditampilkan
  const kasbonSupported = useLiveQuery(() => getMeta("kasbon_supported"), []);

  // Paket efektif, kasir mengikuti plan admin tenant-nya (dari backend /me)
  const isFreePlan = user
    ? (user.effective_plan ?? user.subscription_plan ?? "free") === "free"
    : true;
  // Buka modal tawaran upgrade (QRIS dll.) alih-alih alert biasa
  const showUpgrade = useUpgradeModalStore((st) => st.show);

  // Fetch kategori & shift SEKALI saat halaman pertama load
  useEffect(() => {
    // QRIS toko terbaru dari admin. Sengaja bukan fetchCurrentUser(): itu
    // mengosongkan user kalau request gagal, padahal kasir harus tetap jalan.
    authService.me().then((u) => useAuthStore.getState().setUser(u)).catch(() => {});
    loadCurrentShift();
  }, []);

  // Keranjang yang dipulihkan setelah refresh dicocokkan dengan katalog terbaru
  // (offline: dengan katalog yang tersimpan di perangkat)
  useEffect(() => {
    if (!user?.id) return;
    (async () => {
      await pullCatalog();
      // Kasbon belum dijawab: isi keranjang dibiarkan sama dengan kirimannya
      if (useCartStore.getState().kasbonPending) return;
      if ((await getMeta("tenant_id")) !== user.tenant_id) return;
      const products = await db.products.toArray();
      const { items, notice } = reconcileCart(useCartStore.getState().items, products);
      useCartStore.setState({ items });
      if (notice) toast(notice, "error");
    })().catch(() => {});
  }, [user?.id]);

  // Belum ada shift aktif → langsung tampilkan form buka shift di depan,
  // sebelum kasir sempat menyentuh grid produk / keranjang.
  useEffect(() => {
    if (!shiftLoading && !currentShift) setShiftOpenModal(true);
  }, [shiftLoading, currentShift]);

  // Tombol "Tutup shift" di peringatan dashboard membuka /kasir?tutup=1
  useEffect(() => {
    if (!currentShift || new URLSearchParams(window.location.search).get("tutup") !== "1") return;
    window.history.replaceState(null, "", "/kasir");
    void openCloseModal();
  }, [currentShift]);


  // ============================================================
  // handleCheckout, Proses pembayaran
  //
  // Alur:
  //   1. Buat order di backend → dapat order_id
  //   2. Buat transaksi → backend buat Midtrans order → dapat snap_token
  //   3. Buka Midtrans Snap popup dengan snap_token
  //   4. User bayar → Midtrans kirim webhook ke backend
  //   5. Backend update status order + transaksi
  //
  // getOrderPayload() mengubah items keranjang ke format backend:
  //   [{ product_id: 1, quantity: 2 }, { product_id: 3, quantity: 1 }]
  // ============================================================
  // ── Checkout (tunai & digital) ──
  /**
   * buildReceipt, Susun objek data struk dari hasil create order + pilihan
   * pembayaran. Dipakai showReceipt() untuk mengisi ReceiptModal.
   */
  const buildReceipt = (orderRes, cashAmount, paymentMethod) => ({
    store_name:     user?.tenant_name ?? "KasirAI",
    order_number:   orderRes.data?.order_number ?? orderRes.order?.order_number ?? orderRes.order_number ?? "-",
    // Order offline: nomor sementara (OFF-xxxx) sampai tersinkron ke server
    pending_sync:   !!orderRes.pending_sync,
    kasir:          user?.name ?? "Kasir",
    date:           new Date().toLocaleString("id-ID"),
    items:          [...items],
    // Order digital: angka dari server, karena itu yang ditagih Midtrans
    subtotal:       Number(orderRes.data?.subtotal ?? getSubtotal()),
    // Order digital: diskon dari server. Server lama tidak mengirimnya = tidak dipotong
    discount:       orderRes.data ? Number(orderRes.data.discount ?? 0) : getDiscount(),
    tax:            Number(orderRes.data?.tax ?? getTax()),
    total:          Number(orderRes.data?.total ?? getTotal()),
    cash:           cashAmount,
    change:         Math.max(0, cashAmount - getTotal()),
    payment_method: paymentMethod,
    debt:           orderRes.data?.kasbon?.remaining ?? 0,
    customer_phone: customerPhone,
  });

  /** showReceipt, Tampilkan struk lalu bersihkan keranjang & field input. */
  const showReceipt = (data) => {
    setReceiptData(data);
    setReceiptOpen(true);
    clearCart();
    setNotes("");
    setCustomerPhone("");
    setCartVisible(false);
    setMethod("cash");
  };

  /**
   * handleManualCheckout, Checkout yang dikonfirmasi kasir (tunai atau QRIS
   * toko): blokir bila shift belum dibuka atau di luar jam shift → simpan ke
   * outbox (IndexedDB) → tampilkan struk → kirim ke server (POST /sync/orders).
   *
   * Online maupun offline lewat jalur yang sama. Kalau server terjangkau,
   * nomor order asli langsung menggantikan nomor sementara di struk; kalau
   * tidak, order dikirim otomatis begitu koneksi kembali.
   */
  const handleManualCheckout = async (amount, method) => {
    if (!currentShift) {
      toast("Kamu harus membuka shift terlebih dahulu sebelum bertransaksi.", "error");
      return;
    }
    if (!shiftWithinWindow) {
      toast(`Jam shift ${currentShift.shift_name} (${currentShift.start_time}–${currentShift.end_time}) sudah berakhir. Lakukan klerk untuk menutup shift.`, "error");
      return;
    }
    if (getTotals().discountError) {
      toast(getTotals().discountError, "error");
      return;
    }
    setCashModal(false);
    setQrisModal(false);
    setPaying(true);
    let entry;
    try {
      entry = await enqueueOrder({
        items: items.map((i) => ({ product_id: i.product_id, quantity: i.quantity, price: i.price })),
        payment_method:  method,
        amount_tendered: method === "cash" ? amount : null,
        customer_phone:  customerPhone,
        notes,
        shift_id:        currentShift.id,
        total:           getTotal(),
        tax_rate:        getTaxRate(),
        discount:        getDiscount(),
      });
    } catch (err) {
      setPaying(false);
      toast("Gagal menyimpan transaksi di perangkat: " + (err?.message ?? err), "error");
      // Keranjang tetap tersimpan; kasir diarahkan masuk lagi
      if (err?.code === "ERR_SESSION") goToLogin();
      return;
    }

    const receipt = buildReceipt({ order_number: entry.local_number, pending_sync: true }, amount, method === "qris" ? "QRIS" : "Tunai");
    showReceipt(receipt);
    trackOnce("order_paid_first", { metode: method === "qris" ? "qris_manual" : "tunai" });
    setPaying(false);

    // Kirim sekarang; struk diperbarui dengan nomor order asli kalau berhasil
    await pushOutbox();
    const synced = await getOutboxEntry(entry.client_uuid);
    if (synced?.status === "done" && synced.order_number) {
      // Struk memakai angka server; uang diterima & kembalian tetap yang sebenarnya
      setReceiptData((r) => (r && r.order_number === entry.local_number
        ? { ...r, ...synced.server, order_number: synced.order_number, pending_sync: false } : r));
      if (synced.server && Math.abs(synced.server.total - entry.total) >= 0.01) {
        toast(`Total di sistem ${formatCurrency(synced.server.total)}, beda dengan yang ditagih ${formatCurrency(entry.total)}. Cek pesanan ${synced.order_number}.`, "error");
      } else if (!synced.server && entry.payload.discount > 0) {
        toast(`Server belum mencatat diskon. Cek pesanan ${synced.order_number}.`, "error");
      }
      loadCurrentShift();
    }
  };

  /**
   * handleKasbonCheckout, Penjualan utang. Wajib online (tidak lewat outbox)
   * dan wajib nomor HP pelanggan. Isi kiriman dan kuncinya disimpan bersama
   * keranjang: kirim ulang setelah sinyal putus atau reload tidak mencatat dua kali.
   */
  const handleKasbonCheckout = async () => {
    if (items.length === 0 || paying) return;
    let pending = useCartStore.getState().kasbonPending;
    const retry = !!pending;
    if (!retry) {
      if (!currentShift) return toast("Kamu harus membuka shift terlebih dahulu sebelum bertransaksi.", "error");
      if (!shiftWithinWindow) {
        return toast(`Jam shift ${currentShift.shift_name} (${currentShift.start_time}–${currentShift.end_time}) sudah berakhir. Lakukan klerk untuk menutup shift.`, "error");
      }
      if (customerPhone.replace(/\D/g, "").length < 9) return toast("Isi No. HP pelanggan dulu. Kasbon wajib punya nomor HP.", "error");
      if (getTotal() <= 0) return toast("Total Rp 0 tidak perlu kasbon. Gunakan TUNAI.", "error");
      if (!confirm(`Catat ${formatCurrency(getTotal())} sebagai kasbon untuk ${customerPhone}?`)) return;

      const payload = {
        items: getOrderPayload(),
        payment_method: "kasbon",
        customer_phone: customerPhone,
        notes,
        ...(getDiscount() > 0 ? { discount: getDiscount() } : {}),
      };
      pending = { signature: JSON.stringify(payload), uuid: uuid() };
      useCartStore.setState({ kasbonPending: pending });
    }
    setPaying(true);
    try {
      const res = await needsServer("Kasbon", () => orderService.create({ ...JSON.parse(pending.signature), client_uuid: pending.uuid }));
      useCartStore.setState({ kasbonPending: null });
      // Server lama mengabaikan payment_method: pesanannya tersimpan tanpa kasbon
      if (!res.data?.kasbon) {
        clearCart();
        setNotes("");
        setCustomerPhone("");
        setMethod("cash");
        alert("Server belum mendukung kasbon. Pesanan tersimpan TANPA kasbon, cek di menu Pesanan.");
        return;
      }
      const saved = Number(res.data.total);
      if (Math.abs(saved - getTotal()) >= 0.01) toast(`Harga baru saja berubah. Kasbon tercatat ${formatCurrency(saved)}.`, "error");
      showReceipt(buildReceipt(res, 0, "KASBON"));
      void pullCatalog().catch(() => {});
      void loadCurrentShift({ silent: true });
    } catch (err) {
      const status = err.response?.status;
      // 422 = pasti ditolak. 4xx lain di kiriman pertama juga belum tercatat.
      if (status === 422 || (!retry && status && status < 500)) {
        useCartStore.setState({ kasbonPending: null });
        toast(getErrorMessage(err), "error");
      } else {
        toast("Kasbon mungkin sudah tercatat. Tekan lagi, tidak akan tercatat dua kali.", "error");
      }
    } finally {
      setPaying(false);
    }
  };

  /**
   * loadMidtransSnap, Muat script Snap JS dari Midtrans secara dinamis
   * (sekali saja per halaman) dengan data-client-key milik tenant.
   * Mengembalikan Promise yang resolve saat script siap.
   */
  const loadMidtransSnap = (clientKey) => new Promise((resolve, reject) => {
    if (window.snap) return resolve();
    const existing = document.getElementById("midtrans-snap-js");
    if (existing) { existing.onload = resolve; return; }
    const script = document.createElement("script");
    script.id = "midtrans-snap-js";
    script.src = process.env.NEXT_PUBLIC_MIDTRANS_SNAP_URL ?? "https://app.midtrans.com/snap/snap.js";
    script.setAttribute("data-client-key", clientKey);
    script.onload  = resolve;
    script.onerror = () => reject(new Error("Gagal memuat Midtrans Snap."));
    document.body.appendChild(script);
  });

  /**
   * handleDigitalCheckout, Checkout QRIS/digital via Midtrans Snap.
   * Pra-kondisi: keranjang terisi, shift aktif & dalam jam, plan ≥ Pro,
   * client key Midtrans sudah dikonfigurasi tenant. Snapshot struk dibuat
   * dari hasil create order; window.snap.pay memutuskan redirect akhir.
   */
  const handleDigitalCheckout = async () => {
    if (items.length === 0) return toast("Keranjang masih kosong!", "error");
    if (!online) {
      toast("Pembayaran digital (Midtrans) butuh internet. Saat offline, gunakan TUNAI atau QRIS toko.", "error");
      return;
    }
    if (!currentShift) {
      toast("Kamu harus membuka shift terlebih dahulu sebelum bertransaksi.", "error");
      return;
    }
    if (!shiftWithinWindow) {
      toast(`Jam shift ${currentShift.shift_name} (${currentShift.start_time}–${currentShift.end_time}) sudah berakhir. Lakukan klerk untuk menutup shift.`, "error");
      return;
    }
    if (isFreePlan) {
      showUpgrade("qris");
      return;
    }
    if (getTotal() <= 0) {
      toast("Total Rp 0 tidak bisa dibayar digital. Gunakan TUNAI.", "error");
      return;
    }
    if (!user?.midtrans_client_key) {
      toast("Midtrans belum dikonfigurasi. Masuk ke Profil → atur Midtrans Client Key & Server Key terlebih dahulu.", "error");
      return;
    }
    setPaying(true);
    try {
      await loadMidtransSnap(user.midtrans_client_key);
      const shown = getTotal(); // total yang dilihat kasir

      const orderRes  = await orderService.create({
        items: getOrderPayload(),
        notes,
        ...(customerPhone ? { customer_phone: customerPhone } : {}),
        ...(getDiscount() > 0 ? { discount: getDiscount() } : {}),
      });
      const orderId   = orderRes.data?.id ?? orderRes.order?.id;
      const serverTotal = Number(orderRes.data?.total ?? orderRes.order?.total);
      if (Math.abs(serverTotal - shown) >= 0.01) {
        await cancelMismatchedOrder(orderId, serverTotal, shown);
        return;
      }
      const txRes     = await transactionService.create({ order_id: orderId });
      const snapToken = txRes.snap_token ?? txRes.data?.snap_token;

      if (snapToken && window.snap) {
        snapOpen.current = true;
        window.snap.pay(snapToken, {
          onSuccess: () => {
            snapOpen.current = false;
            showReceipt(buildReceipt(orderRes, getTotal(), "QRIS"));
            trackOnce("order_paid_first", { metode: "qris" });
            loadCurrentShift();
          },
          onPending: () => { snapOpen.current = false; toast("Menunggu pembayaran..."); },
          onError:   () => { snapOpen.current = false; toast("Pembayaran gagal. Coba lagi.", "error"); },
          onClose:   () => { snapOpen.current = false; },
        });
      } else if (snapToken) {
        showReceipt(buildReceipt(orderRes, getTotal(), "Digital"));
      } else {
        showReceipt(buildReceipt(orderRes, getTotal(), "Tunai"));
      }
    } catch (err) {
      // Backend memblokir pembayaran digital untuk paket Free (422 plan_required)
      if (err.response?.data?.plan_required) showUpgrade("qris");
      else toast(err.response?.data?.message ?? "Gagal checkout. Coba lagi.", "error");
    } finally { setPaying(false); }
  };

  /** Total server beda: pembayaran tidak dibuka, order dibatalkan, harga disegarkan. */
  const cancelMismatchedOrder = async (orderId, serverTotal, shown) => {
    const message = `Total di server ${formatCurrency(serverTotal)}, di kasir ${formatCurrency(shown)}. Pembayaran tidak dibuka.`;
    try {
      await orderService.updateStatus(orderId, "cancelled");
    } catch {
      toast(`${message} Batalkan pesanannya di menu Pesanan.`, "error");
      return;
    }
    await pullCatalog().catch(() => {});
    const products = await db.products.toArray();
    useCartStore.setState({ items: reconcileCart(useCartStore.getState().items, products).items });
    toast(`${message} Cek keranjang lalu bayar lagi.`, "error");
  };

  // ── Shift Functions ──
  /**
   * loadCurrentShift, Ambil shift aktif tenant + status jam kerja
   * (within_window). Dipanggil saat halaman dibuka dan setelah
   * checkout / buka-tutup shift.
   */
  const loadCurrentShift = async ({ silent = false } = {}) => {
    if (!silent) setShiftLoading(true);
    try {
      const res = await shiftService.getCurrent();
      if (res.data) {
        setCurrentShift(res.data);
        setShiftWithinWindow(res.within_window !== false);
      } else {
        setCurrentShift(null);
        setShiftWithinWindow(true);
      }
    } catch (e) {
      // Offline: pakai shift terakhir yang tersimpan saat sinkron katalog.
      // Shift wajib dibuka saat online (fase 1 rencana offline).
      if (isNetworkError(e)) {
        const cached = await getMeta("shift").catch(() => null);
        setCurrentShift(cached ? {
          ...cached,
          // Format sama dengan ShiftController (d M Y H:i), di jam perangkat
          opened_at: cached.opened_at ? formatShiftTime(new Date(cached.opened_at)) : "-",
        } : null);
        setShiftWithinWindow(cached ? isWithinShiftWindow(cached) : true);
      }
    } finally {
      setShiftLoading(false);
    }
  };

  /**
   * needsServer, Jalankan request yang wajib online. Status `online` baru
   * berubah setelah ada request gagal, jadi tombol bisa saja masih aktif
   * padahal server tak terjangkau: ubah "Network Error" axios jadi pesan
   * yang jelas dan tandai kasir offline.
   */
  //
  // Selalu COBA ke server dulu, walaupun status masih "offline": status itu
  // bisa tertinggal dari request lama yang gagal (mis. server sedang deploy),
  // padahal internet sudah normal. Pesan membedakan HP tanpa internet vs
  // server yang tidak menjawab.
  const needsServer = async (action, request) => {
    try {
      const res = await request();
      useOfflineStore.getState().setStatus({ online: true });
      return res;
    } catch (e) {
      if (!isNetworkError(e)) throw e;
      useOfflineStore.getState().setStatus({ online: false });
      throw new Error(
        typeof navigator !== "undefined" && navigator.onLine === false
          ? `${action} butuh internet. Sambungkan perangkat lalu coba lagi.`
          : `${action} butuh koneksi ke server, tapi server belum menjawab. Coba lagi sebentar lagi.`
      );
    }
  };

  /** handleOpenShift, Buka shift baru (payload dari ShiftOpenModal). */
  const handleOpenShift = async (payload) => {
    const res = await needsServer("Buka shift", () => shiftService.open(payload));
    void pullCatalog().catch(() => {}); // simpan shift baru untuk dipakai saat offline
    setCurrentShift(res.data);
    setShiftOpenModal(false);
    trackOnce("shift_opened_first");
  };

  /**
   * handleCloseShift, Tutup shift + beri konfirmasi hasil rekonsiliasi kas
   * ke kasir, lalu muat ulang status shift.
   */
  const handleCloseShift = async (payload) => {
    if (useOfflineStore.getState().pendingCount > 0) {
      await pushOutbox();
      if (useOfflineStore.getState().pendingCount > 0) {
        throw new Error("Masih ada transaksi offline yang belum terkirim. Tunggu sampai terkirim supaya rekap kas shift lengkap.");
      }
    }
    const res = await needsServer("Tutup shift", () => shiftService.close(currentShift.id, payload));
    void pullCatalog().catch(() => {});
    setShiftCloseModal(false);
    setCurrentShift(null);
    setShiftReport(null);

    // Beri konfirmasi hasil rekonsiliasi kas ke kasir
    const diff = res.data?.difference ?? 0;
    const status =
      diff === 0 ? "Kas PAS "
      : diff > 0 ? `Kas LEBIH ${formatCurrency(diff)} `
      : `Kas KURANG ${formatCurrency(Math.abs(diff))} `;
    toast(`Shift berhasil ditutup.\nSelisih kas: ${status.trim()}`, "success");

    // Muat ulang status shift → tampilkan saran shift berikutnya di info bar
    loadCurrentShift();
  };

  /**
   * openCloseModal, Ambil laporan shift terkini lalu buka modal tutup shift.
   * Laporan (laci tunai + ringkasan) jadi basis rekonsiliasi.
   */
  const openCloseModal = async () => {
    setCloseReportLoading(true);
    try {
      const res = await needsServer("Tutup shift", () => shiftService.getReport(currentShift.id));
      setShiftReport(res.data);
      setShiftCloseModal(true);
    } catch (e) {
      toast(getErrorMessage(e), "error");
    } finally {
      setCloseReportLoading(false);
    }
  };

  /** openShiftHistory, Ambil semua riwayat shift lalu buka modal daftarnya. */
  const openShiftHistory = async () => {
    try {
      const res = await shiftService.getAll();
      setShiftHistory(res.data ?? []);
      setShiftHistoryModal(true);
    } catch (e) {
      toast(getErrorMessage(e), "error");
    }
  };

  /** viewShiftReport, Buka detail laporan shift tertentu dari riwayat. */
  const viewShiftReport = async (shift) => {
    setShiftHistoryModal(false);
    setCloseReportLoading(true);
    try {
      const res = await shiftService.getReport(shift.id);
      setShiftReport(res.data);
      setShiftCloseModal(true);
    } catch (e) {
      toast(getErrorMessage(e), "error");
    } finally {
      setCloseReportLoading(false);
    }
  };

  // ── Scan barcode (SKU = kode barcode) ──
  const [cameraOpen,      setCameraOpen]      = useState(false);
  const [cameraSupported, setCameraSupported] = useState(false);
  const snapOpen = useRef(false); // popup Midtrans sedang terbuka

  useEffect(() => {
    if (!navigator.mediaDevices?.getUserMedia) return;
    window.BarcodeDetector?.getSupportedFormats()
      .then((formats) => setCameraSupported(formats.length > 0))
      .catch(() => {});
  }, []);

  /** addByCode, Tambah produk yang SKU-nya persis sama dengan hasil scan. */
  const addByCode = (code) => {
    const product = findBySku(allProducts, code);
    if (!product) return toast(`Produk dengan SKU "${code}" tidak ditemukan.`, "error");
    if (product.stock <= 0) return toast(`Stok ${product.name} habis.`, "error");
    const inCart = useCartStore.getState().items.find((i) => i.product_id === product.id)?.quantity ?? 0;
    if (inCart >= product.stock) return toast(`Stok ${product.name} hanya ${product.stock}.`, "error");
    if (addItem(product) === false) return;
    toast(`${product.name} ditambahkan.`, "success");
  };

  /** handleSearchKey, Enter di kolom cari: scanner yang mengetik di situ. */
  const handleSearchKey = (e) => {
    if (e.key !== "Enter" || paying || snapOpen.current) return;
    const input = e.currentTarget;
    const code = input.value.trim();
    if (!code) return;
    const q = code.toLowerCase();
    if (!findBySku(allProducts, code)
        && (allProducts ?? []).some((p) => p.name.toLowerCase().includes(q) || (p.sku ?? "").toLowerCase().includes(q))) {
      input.select(); // pencarian biasa; ketikan atau scan berikutnya menimpa
      return;
    }
    addByCode(code);
    setSearch("");
  };

  // Scanner, di mana pun fokusnya. Selain di keranjang HP, dialog menolak scan.
  const scanRef = useRef(null);
  scanRef.current = {
    inDialog: () => [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')]
      .some((d) => !d.querySelector("[data-cart-panel]")),
    isKnown: (code) => !!findBySku(allProducts, code),
    add: (code, inDialog) => {
      if (paying || snapOpen.current) return;
      if (inDialog) return toast("Tutup dialog dulu untuk scan.", "error");
      if (!locked && !shiftLoading) addByCode(code);
    },
  };

  useEffect(() => {
    const buffer = createKeyBuffer();
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const field = e.target.closest?.('textarea,input:not([type="checkbox"]):not([type="radio"])') ?? null;
      // Spasi di tengah kode jangan sampai menekan tombol yang sedang fokus
      if (e.key === " " && !field && buffer.active()) e.preventDefault();
      const hit = buffer.push(e.key, e.timeStamp, e.target, field?.value ?? "");
      if (!hit) return;
      const inDialog = scanRef.current.inDialog();
      const scan = pickScan(hit, { inField: !!field, inDialog, isKnown: scanRef.current.isKnown });
      if (!scan) return;
      // Enter dari scanner jangan menekan tombol atau mengirim form
      e.preventDefault();
      e.stopPropagation();
      // Kolom SKU dan cari produk di Kelola produk memang untuk diisi scanner
      if (field?.dataset.scan === "keep") return;
      if (field) restoreValue(field, scan.before);
      scanRef.current.add(scan.code, inDialog);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // ── Pesanan tersimpan (parkir) ──
  const parkedOrders = useLiveQuery(() => listParked(user?.tenant_id), [user?.tenant_id], []);
  const [parkOpen,   setParkOpen]   = useState(false);
  const [parkedOpen, setParkedOpen] = useState(false);
  const [parkBusy,   setParkBusy]   = useState(false);

  /** parkOrder, Simpan keranjang aktif. Dikosongkan hanya kalau sudah tersimpan. */
  const parkOrder = async (name) => {
    const cart = useCartStore.getState();
    if (parkBusy || !cart.items.length || !confirmDropKasbon()) return;
    setParkBusy(true);
    try {
      await parkCart(user?.tenant_id, cart, name);
      // Dialog sempat ditutup dan keranjang berubah: jangan dikosongkan
      if (useCartStore.getState().items === cart.items) {
        useCartStore.setState({ ...EMPTY_CART });
        setMethod("cash");
      }
      setParkOpen(false);
      toast("Pesanan disimpan.", "success");
    } catch (err) {
      toast("Gagal menyimpan pesanan, keranjang tidak diubah: " + (err?.message ?? err), "error");
    } finally {
      setParkBusy(false);
    }
  };

  /**
   * resumeOrder, Lanjutkan pesanan tersimpan. Harga & stok dicocokkan lagi;
   * keranjang aktif disimpan dulu, tidak ditimpa.
   */
  const resumeOrder = async (id) => {
    if (parkBusy) return;
    if (useCartStore.getState().items.length
        && !confirm("Keranjang masih berisi. Simpan dulu keranjang ini, lalu lanjutkan pesanan yang dipilih?")) return;
    if (!confirmDropKasbon()) return;
    setParkBusy(true);
    try {
      await pullCatalog().catch(() => {});
      const order = await db.parked.get(id);
      if (!order || order.tenant_id !== user?.tenant_id) {
        toast("Pesanan ini sudah tidak ada.", "error");
        return;
      }
      let next = { items: order.items, removed: [], notice: "" };
      if ((await getMeta("tenant_id")) === user.tenant_id) next = reconcileCart(order.items, await db.products.toArray());
      const gone = next.removed.join(", ");
      if (!next.items.length) {
        toast(`Semua produk di pesanan ini habis atau tidak dijual: ${gone}. Pesanan tetap tersimpan.`, "error");
        return;
      }
      const active = useCartStore.getState();
      if (active.items.length) await parkCart(user.tenant_id, active);
      useCartStore.setState({ items: next.items, customerPhone: order.customerPhone ?? "", notes: order.notes ?? "", discount: order.discount ?? null, undo: null });
      setParkedOpen(false);
      if (gone) toast(`TIDAK ikut dilanjutkan karena habis atau tidak dijual: ${gone}.`, "error");
      // Perubahan jumlah & harga (tanpa baris produk yang dibuang, sudah disebut di atas)
      const changes = next.notice.split("\n").filter((line) => line && !line.startsWith("Dibuang")).join("\n");
      if (changes) toast(changes, "error");
      // Hapus dari daftar hanya kalau keranjang sudah benar-benar tersimpan
      const restored = useCartStore.getState();
      if (saveCart(restored.owner, restored)) await db.parked.delete(id);
    } catch (err) {
      toast("Gagal melanjutkan pesanan: " + (err?.message ?? err), "error");
    } finally {
      setParkBusy(false);
    }
  };

  const deleteParked = (order) => {
    if (!confirm("Hapus pesanan tersimpan ini?")) return;
    db.parked.delete(order.id).catch(() => toast("Gagal menghapus pesanan.", "error"));
  };

  // Total item di keranjang (jumlah unit, bukan jenis produk)
  // Dipakai untuk badge di tombol  mobile
  const totalItems = items.reduce((s, i) => s + i.quantity, 0);

  const qtyOf = useMemo(() => Object.fromEntries(items.map((i) => [i.product_id, i.quantity])), [items]);
  const productById = useMemo(() => new Map((allProducts ?? []).map((p) => [p.id, p])), [allProducts]);
  const selectedName = categories.find((c) => String(c.id) === selCategory)?.name;
  const locked = !shiftLoading && !currentShift;

  // Metode bayar yang tersedia. QRIS toko hanya muncul kalau admin sudah memasangnya.
  const methods = [
    { key: "cash", label: "Tunai" },
    ...(user?.qris_image_url ? [{ key: "qris", label: "QRIS" }] : []),
    { key: "digital", label: isFreePlan ? "Digital (Pro)" : "Digital" },
    ...(kasbonSupported || kasbonPending ? [{ key: "kasbon", label: "Kasbon" }] : []),
  ];
  const activeMethod = methods.some((m) => m.key === method) ? method : "cash";
  const digitalOffline = activeMethod === "digital" && !online;
  // Kiriman yang belum dijawab tetap boleh diulang walau status masih offline
  const kasbonOffline  = activeMethod === "kasbon" && !online && !kasbonPending;

  /** handlePay, Tombol "Bayar": buka alur sesuai metode yang dipilih. */
  const handlePay = () => {
    if (items.length === 0) return;
    const invalid = customerError(customerPhone, notes);
    if (invalid) return toast(invalid, "error");
    if (discountError) return toast(discountError, "error");
    if (activeMethod !== "kasbon" && !confirmDropKasbon()) return;
    if (activeMethod !== "digital" && getDiscount() > 0 && getTotal() === 0
        && !confirm("Diskon membuat total menjadi Rp 0. Lanjutkan?")) return;
    if (activeMethod === "cash") setCashModal(true);
    else if (activeMethod === "qris") setQrisModal(true);
    else if (activeMethod === "kasbon") void handleKasbonCheckout();
    else handleDigitalCheckout().catch(() => toast("Pembayaran digital gagal dibuka. Cek daftar pesanan sebelum mencoba lagi.", "error"));
  };

  /** Tarik untuk segarkan: unduh katalog terbaru + status shift. */
  const handleRefresh = async () => {
    const [ok] = await Promise.all([pullCatalog(), loadCurrentShift({ silent: true })]);
    if (!ok) toast("Belum bisa menyegarkan. Cek koneksi internet.", "error");
  };

  // ── Isi keranjang, dipakai panel kanan (desktop) & lembar bawah (HP) ──
  const cartPanel = (
    <>
      <div data-cart-panel className="px-5 lg:pt-5 pb-2 flex items-center justify-between shrink-0">
        <h2 className="text-3xl">Keranjang</h2>
        <div className="flex items-center">
          {items.length > 0 && (
            <button type="button" onClick={clearCart} className="min-h-[44px] px-2 text-sm font-semibold text-brand-rust hover:underline">
              Kosongkan
            </button>
          )}
          <button type="button" onClick={() => setCartVisible(false)} aria-label="Tutup keranjang"
            className="lg:hidden w-11 h-11 -mr-2 rounded-full flex items-center justify-center hover:bg-brand-sand">
            <X size={20} />
          </button>
        </div>
      </div>

      {(items.length > 0 || parkedOrders.length > 0) && (
        <div className="px-5 pb-2 flex gap-2 shrink-0">
          {items.length > 0 && (
            <button type="button" onClick={() => setParkOpen(true)}
              className="flex-1 min-h-[44px] rounded-xl text-sm font-semibold ring-1 ring-inset ring-[var(--line)] hover:bg-brand-cream">
              Simpan pesanan
            </button>
          )}
          {parkedOrders.length > 0 && (
            <button type="button" onClick={() => setParkedOpen(true)}
              className="flex-1 min-h-[44px] rounded-xl text-sm font-semibold ring-1 ring-inset ring-[var(--line)] hover:bg-brand-cream">
              Tersimpan ({parkedOrders.length})
            </button>
          )}
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 scrollbar-thin">
        {items.length === 0 ? (
          <div className="h-full flex items-center justify-center text-center text-brand-muted py-12">
            Pilih produk untuk mulai pesanan
          </div>
        ) : (
          <ul>
            <AnimatePresence initial={false}>
              {items.map((item) => (
                <CartItem
                  key={item.product_id}
                  item={item}
                  product={productById.get(item.product_id)}
                  onAdd={() => addItem({ id: item.product_id, name: item.name, price: item.price, stock: item.stock })}
                  onRemove={() => removeItem(item.product_id)}
                  onDelete={() => deleteItem(item.product_id)}
                  onSetQty={(qty) => setQuantity(item.product_id, qty)}
                />
              ))}
            </AnimatePresence>
          </ul>
        )}
      </div>

      {/* Di bawah daftar, supaya baris tidak bergeser saat pesan ini muncul */}
      {undo && (
        <div role="status" className="px-5 py-1 flex items-center gap-3 shrink-0 text-sm bg-brand-sand">
          <span className="flex-1 min-w-0 truncate">{undo.item.name} dihapus</span>
          <button type="button" onClick={() => { const notice = undoRemove(allProducts); if (notice) toast(notice, "error"); }}
            className="min-h-[44px] px-3 rounded-xl font-semibold text-brand-rust hover:underline">
            Urungkan
          </button>
        </div>
      )}

      <div className="px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] shrink-0 space-y-2.5 border-t border-brand-black/60">
        <input
          type="tel" value={customerPhone} maxLength={PHONE_MAX} onChange={(e) => setCustomerPhone(e.target.value)}
          placeholder={activeMethod === "kasbon" ? "No. HP pelanggan (wajib)" : "No. HP pelanggan (struk WA)"} aria-label="Nomor HP pelanggan"
          className="w-full h-11 px-3.5 text-sm border-2 border-brand-black bg-white"
        />
        <input
          type="text" value={notes} maxLength={NOTES_MAX} onChange={(e) => setNotes(e.target.value)}
          placeholder="Catatan pesanan (opsional)" aria-label="Catatan pesanan"
          className="w-full h-11 px-3.5 text-sm border-2 border-brand-black bg-white"
        />

        {discountSupported && items.length > 0 && (
          <div className="flex gap-2">
            <input
              type="text" inputMode={discount?.type === "percent" ? "decimal" : "numeric"} maxLength={12}
              value={discount?.value ?? ""} aria-invalid={!!discountError}
              onChange={(e) => setDiscount({ type: discount?.type ?? "amount", value: e.target.value })}
              placeholder={discount?.type === "percent" ? "Diskon (%)" : "Diskon (Rp)"} aria-label="Diskon"
              className="flex-1 min-w-0 h-11 px-3.5 text-sm border-2 border-brand-black bg-white"
            />
            <div className="flex gap-1" role="group" aria-label="Jenis diskon">
              {[["amount", "Rp"], ["percent", "%"]].map(([type, label]) => {
                const active = (discount?.type ?? "amount") === type;
                return (
                  <button key={type} type="button" aria-pressed={active}
                    onClick={() => { if (!active) setDiscount({ type, value: "" }); }}
                    className={`w-11 h-11 rounded-xl text-sm font-semibold ring-1 ring-inset ${active ? "bg-brand-sand ring-brand-black" : "ring-[var(--line)] hover:bg-brand-cream"}`}>
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {discountError && <p role="alert" className="text-sm font-semibold text-danger">{discountError}</p>}

        <dl className="rounded-2xl bg-brand-cream/70 px-4 py-3 text-[15px]">
          <div className="flex justify-between text-brand-muted"><dt>Subtotal</dt><dd className="font-mono">{formatCurrency(getSubtotal())}</dd></div>
          {getDiscount() > 0 && (
            <div className="flex justify-between text-brand-muted"><dt>Diskon</dt><dd className="font-mono">-{formatCurrency(getDiscount())}</dd></div>
          )}
          {getTax() > 0 && (
            <div className="flex justify-between text-brand-muted"><dt>PPN 11%</dt><dd className="font-mono">{formatCurrency(getTax())}</dd></div>
          )}
          <div className="flex justify-between items-baseline font-bold mt-1">
            <dt className="text-lg">Total</dt>
            <dd className="font-mono text-2xl tracking-tight text-brand-rust">{formatCurrency(getTotal())}</dd>
          </div>
        </dl>

        <div className={`grid gap-2 ${methods.length > 3 ? "grid-cols-2" : "grid-cols-3"}`} role="group" aria-label="Metode pembayaran">
          {methods.map((m) => (
            <button key={m.key} type="button" onClick={() => setMethod(m.key)} aria-pressed={activeMethod === m.key}
              disabled={m.key === "kasbon" && !online && !kasbonPending}
              className={`min-h-[44px] rounded-xl text-sm font-semibold disabled:opacity-40 ${
                activeMethod === m.key ? "bg-brand-sand ring-1 ring-inset ring-brand-black" : "ring-1 ring-inset ring-[var(--line)] hover:bg-brand-cream"
              }`}>
              {m.label}
            </button>
          ))}
        </div>

        {kasbonPending ? (
          <p role="alert" className="text-sm font-semibold text-danger text-center">Kasbon mungkin sudah tercatat. Tekan lagi, tidak akan tercatat dua kali.</p>
        ) : !online && <p className="text-[13px] text-brand-muted text-center">Kasbon butuh internet.</p>}

        <button type="button" onClick={handlePay} disabled={items.length === 0 || paying || digitalOffline || kasbonOffline || !!discountError}
          className="w-full min-h-[56px] rounded-2xl bg-brand-black text-white font-bold text-[17px] hover:bg-brand-black/85 disabled:bg-brand-sand disabled:text-brand-muted disabled:cursor-not-allowed">
          {paying ? "Memproses..." : digitalOffline ? "Digital butuh internet" : kasbonOffline ? "Kasbon butuh internet"
            : activeMethod === "kasbon" && items.length ? `Catat kasbon ${formatCurrency(getTotal())}`
            : items.length ? `Bayar ${formatCurrency(getTotal())}` : "Bayar"}
        </button>

        {/* Admin yang belum memasang QRIS toko diberi tautan singkat */}
        {user && !user.qris_image_url && (user.role === "admin" || user.role === "developer") && (
          <p className="text-[13px] text-brand-muted text-center">
            Punya QRIS sendiri? <Link href="/qris" className="underline font-semibold text-brand-rust">Pasang di sini</Link>
          </p>
        )}
        {isFreePlan && activeMethod === "digital" && (
          <p className="text-[13px] text-brand-muted text-center">
            Pembayaran digital otomatis untuk paket Pro & Enterprise.{" "}
            <button type="button" onClick={() => showUpgrade("qris")} className="underline font-semibold text-brand-rust">Lihat paket Pro</button>
          </p>
        )}
      </div>
    </>
  );

  return (
    <>
    <div className="relative h-full">
    <div className={`h-full flex transition-[filter] duration-200 ${locked ? "blur-sm pointer-events-none select-none" : ""}`} inert={locked ? "" : undefined}>

      {/* ═══ Kiri: shift, pencarian, kategori, grid produk ═══ */}
      <div className="relative flex-1 min-w-0 flex flex-col">
        <PullToRefresh onRefresh={handleRefresh} className="px-4 pb-28 lg:px-7 lg:pb-10">

          {/* Kartu shift, ikut bergulir */}
          <section aria-label="Shift" className="mt-3 lg:mt-5 mb-1 rounded-[20px] bg-brand-black text-white p-4 lg:px-6">
            {shiftLoading && !currentShift ? (
              <div className="h-12 animate-pulse rounded-xl bg-white/10" />
            ) : (
              <div className="flex flex-wrap items-center gap-x-2 lg:gap-x-6 gap-y-3">
                <div className="min-w-0 flex-1">
                  <p className="font-serif text-2xl leading-tight truncate" suppressHydrationWarning>{user?.tenant_name ?? "Kasir"}</p>
                  <p className="text-[13px] lg:text-sm text-white/75">
                    {currentShift
                      ? <>Shift {currentShift.shift_name}{currentShift.start_time && currentShift.end_time ? `, ${currentShift.start_time}–${currentShift.end_time}` : ""}<span className="hidden xl:inline">, dibuka {currentShift.opened_at}</span></>
                      : "Belum ada shift aktif"}
                  </p>
                </div>
                {currentShift && (
                  <>
                    {/* Shift dari cache offline tidak punya rekap order (butuh server) */}
                    {currentShift.order_count !== undefined && (
                      <dl className="order-3 lg:order-none w-full lg:w-auto flex justify-between lg:gap-8">
                        <div><dt className="text-[13px] text-white/75">Pesanan</dt><dd className="text-lg lg:text-xl font-bold text-[#e5b17f] font-mono">{currentShift.order_count}</dd></div>
                        <div className="text-right lg:text-left"><dt className="text-[13px] text-white/75">Penjualan shift</dt><dd className="text-lg lg:text-xl font-bold text-[#e5b17f] font-mono">{formatCurrency(currentShift.total_sales ?? 0)}</dd></div>
                      </dl>
                    )}
                    <div className="flex lg:gap-2">
                      <button type="button" onClick={openShiftHistory} className="min-h-[44px] px-2.5 rounded-full text-sm font-semibold hover:bg-white/10">Riwayat</button>
                      {!currentShift.is_stale && (
                        <button type="button" onClick={openCloseModal} disabled={closeReportLoading}
                          className="min-h-[44px] px-4 rounded-full border border-white/35 text-sm font-semibold hover:bg-white/10 disabled:opacity-50">
                          {closeReportLoading ? "Memuat..." : "Tutup shift"}
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </section>

          {currentShift?.is_stale && (
            <div role="alert" className="mt-3 rounded-2xl bg-orange-100 text-orange-900 px-4 py-3 text-sm font-medium flex flex-wrap items-center justify-between gap-3">
              <span>Shift {currentShift.shift_name} yang dibuka {currentShift.opened_at} belum ditutup. Hitung uang di laci lalu tutup shift.</span>
              <button type="button" onClick={openCloseModal} disabled={closeReportLoading} className={BTN_MAIN}>Tutup shift</button>
            </div>
          )}

          {currentShift && !currentShift.is_stale && !shiftWithinWindow && (
            <p role="alert" className="mt-3 rounded-2xl bg-orange-100 text-orange-900 px-4 py-3 text-sm font-medium">
              Di luar jam shift {currentShift.shift_name} ({currentShift.start_time}–{currentShift.end_time}). Transaksi diblokir. Tutup shift ini untuk melanjutkan.
            </p>
          )}

          {/* Pencarian + kategori: lengket di atas saat grid digulir */}
          <div className="sticky top-0 z-10 -mx-4 px-4 lg:-mx-7 lg:px-7 pt-3 pb-3 bg-brand-cream">
            <div className="flex gap-2">
              <label className="relative block flex-1 min-w-0">
                <Search size={20} className="absolute left-4 top-3.5 text-brand-muted" aria-hidden="true" />
                <input
                  type="search" value={search} onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={handleSearchKey}
                  placeholder="Cari produk atau SKU" aria-label="Cari produk"
                  className="w-full h-12 pl-12 pr-4 rounded-2xl !bg-brand-sand/70"
                />
              </label>
              {cameraSupported && (
                <button type="button" onClick={() => setCameraOpen(true)} aria-label="Scan barcode dengan kamera"
                  className="w-12 h-12 shrink-0 rounded-2xl bg-brand-black text-white flex items-center justify-center">
                  <ScanBarcode size={22} aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="snap-row gap-2.5 mt-3 -mx-4 px-4 lg:-mx-7 lg:px-7 scroll-px-4 lg:scroll-px-7" role="group" aria-label="Kategori">
              {[{ id: "", name: "Semua" }, ...categories].map((c) => {
                const active = selCategory === String(c.id);
                return (
                  <button key={c.id || "all"} type="button" onClick={() => setSelCategory(String(c.id))} aria-pressed={active}
                    className={`h-14 pl-2 pr-4 rounded-2xl flex items-center gap-2 text-sm font-semibold whitespace-nowrap ${
                      active ? "bg-brand-yellow" : "bg-white hover:bg-brand-sand"
                    }`}>
                    <ProductArt art={c.art} name={c.id === "" ? "tas belanja" : c.name} className="w-10 h-10" />
                    {c.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-baseline gap-3 mt-3">
            <h2 className="text-3xl">{selectedName ?? "Semua produk"}</h2>
            {!isLoading && <span className="text-sm text-brand-muted">{products.length} produk</span>}
            <button type="button" onClick={() => setProdPanel(true)} className="ml-auto min-h-[44px] text-sm font-semibold text-brand-rust hover:underline">
              Kelola produk
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-[repeat(auto-fill,minmax(172px,1fr))] gap-x-3 sm:gap-x-4 gap-y-[50px] sm:gap-y-[60px] pt-[46px] sm:pt-[54px]" aria-busy={isLoading || undefined}>
            {isLoading
              ? Array.from({ length: 8 }, (_, i) => (
                  <div key={i} className="relative rounded-[20px] bg-white pt-[88px] px-4 pb-4 space-y-3">
                    <div className="skeleton !rounded-full absolute left-1/2 -ml-[50px] -top-9 w-[100px] h-[100px]" />
                    <div className="skeleton h-4 w-3/4 mx-auto" />
                    <div className="skeleton h-3 w-1/3 mx-auto" />
                    <div className="skeleton h-8 w-full" />
                  </div>
                ))
              : products.map((p) => <ProductCard key={p.id} product={p} qty={qtyOf[p.id]} onAdd={addItem} />)}
            {!isLoading && products.length === 0 && (
              <p className="col-span-full text-center py-10 text-brand-muted">
                {!online && !catalogReady
                  ? <>Daftar produk belum tersimpan di perangkat ini.<br />Sambungkan ke internet sekali untuk mengunduhnya.</>
                  : search ? "Produk tidak ditemukan. Coba kata lain." : "Belum ada produk di sini. Tekan Kelola produk untuk menambah."}
              </p>
            )}
          </div>
        </PullToRefresh>

        {/* Keranjang kosong di HP: jalan ke daftar pesanan tersimpan */}
        {totalItems === 0 && parkedOrders.length > 0 && (
          <button type="button" onClick={() => setParkedOpen(true)}
            className="lg:hidden absolute z-20 right-4 bottom-7 h-12 px-5 rounded-full bg-brand-black text-white text-sm font-semibold shadow-lift">
            Tersimpan ({parkedOrders.length})
          </button>
        )}

        {/* Tombol keranjang mengambang, HP & tablet */}
        <AnimatePresence>
          {totalItems > 0 && (
            <motion.button
              type="button" onClick={() => setCartVisible(true)}
              initial={{ y: 90, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 90, opacity: 0 }}
              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              className="lg:hidden absolute z-20 inset-x-4 bottom-7 h-14 rounded-full bg-brand-black text-white pl-5 pr-6 flex items-center gap-3 font-semibold shadow-[0_16px_34px_-10px_rgba(34,20,13,0.65)]"
            >
              <span className="relative"><ShoppingBag size={22} aria-hidden="true" /></span>
              {totalItems} item
              <span className="ml-auto font-bold font-mono">{formatCurrency(getTotal())}</span>
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {/* ═══ Kanan: keranjang (desktop) ═══ */}
      <aside aria-label="Keranjang" className="hidden lg:flex w-[350px] xl:w-[380px] shrink-0 flex-col bg-white border-l border-brand-black">
        {cartPanel}
      </aside>
    </div>

    {/* Keranjang di HP & tablet: lembar dari bawah */}
    <BottomSheet isOpen={cartVisible} onClose={() => setCartVisible(false)} label="Keranjang" bare full below={1024}>
      {cartPanel}
    </BottomSheet>

    {/* Overlay kunci: tampil selama belum ada shift aktif */}
    {!shiftLoading && !currentShift && (
      <div className="absolute inset-0 z-20 flex items-center justify-center bg-brand-black/10">
        <div className="bg-white rounded-neo-xl shadow-lift px-6 py-6 text-center max-w-xs">
          <h2 className="text-2xl mb-1">Kasir terkunci</h2>
          <p className="text-sm text-brand-muted mb-5">Buka shift terlebih dahulu untuk mulai bertransaksi.</p>
          <button onClick={() => setShiftOpenModal(true)}
            className={BTN_MAIN + " w-full"}>
            Buka Shift
          </button>
        </div>
      </div>
    )}
    </div>

    <ParkSheet isOpen={parkOpen} onClose={() => setParkOpen(false)} busy={parkBusy} onSave={parkOrder} />
    <ParkedList isOpen={parkedOpen} onClose={() => setParkedOpen(false)} orders={parkedOrders}
      taxRate={getTaxRate()} busy={parkBusy} onResume={resumeOrder} onDelete={deleteParked} />

    {/* Scan barcode dengan kamera */}
    <BottomSheet isOpen={cameraOpen} onClose={() => setCameraOpen(false)} title="Scan barcode" size="sm">
      <CameraScanner onScan={addByCode} />
    </BottomSheet>

    {/* Bayar tunai */}
    <BottomSheet isOpen={cashModal} onClose={() => setCashModal(false)} label="Bayar tunai" size="sm" bare zIndex={60}>
      <h2 className="text-2xl px-5 pb-3 sm:pt-5 shrink-0">Bayar tunai</h2>
      <CashPaymentModal total={getTotal()} onClose={() => setCashModal(false)}
        onConfirm={(amount) => handleManualCheckout(amount, "cash")} />
    </BottomSheet>

    {/* Bayar QRIS toko (manual) */}
    <BottomSheet isOpen={qrisModal} onClose={() => setQrisModal(false)} label="Bayar QRIS toko" size="sm" bare zIndex={60}>
      <h2 className="text-2xl px-5 pb-3 sm:pt-5 shrink-0">Bayar QRIS toko</h2>
      <QrisPaymentModal imageUrl={user?.qris_image_url} total={getTotal()} onClose={() => setQrisModal(false)}
        onConfirm={() => handleManualCheckout(getTotal(), "qris")} />
    </BottomSheet>

    {/* Modal struk setelah sukses */}
    <ReceiptModal
      isOpen={receiptOpen}
      data={receiptData}
      onClose={() => setReceiptOpen(false)}
    />

    {/* Panel kelola produk, di-render di luar flex layout agar bisa fixed overlay */}
    <QuickProductPanel
      isOpen={prodPanel}
      onClose={() => setProdPanel(false)}
      categories={categories}
      // Callback setelah produk disimpan: refresh grid produk di halaman kasir
      onProductSaved={() => void pullCatalog().catch(() => {})}
    />

    {/* Shift modals */}
    <ShiftOpenModal
      isOpen={shiftOpenModal}
      onClose={() => setShiftOpenModal(false)}
      onConfirm={handleOpenShift}
      user={user}
    />

    <ShiftCloseModal
      isOpen={shiftCloseModal}
      shift={currentShift}
      report={shiftReport}
      user={user}
      onClose={() => setShiftCloseModal(false)}
      onConfirm={handleCloseShift}
    />

    <ShiftHistoryModal
      isOpen={shiftHistoryModal}
      onClose={() => setShiftHistoryModal(false)}
      shifts={shiftHistory}
      onSelectShift={viewShiftReport}
    />
    </>
  );
}
