"use client";

// StockModal, satu dialog untuk stok masuk, opname, dan riwayat stok satu produk.

import { useCallback, useEffect, useState } from "react";
import NeoModal  from "@/components/ui/NeoModal";
import NeoInput  from "@/components/ui/NeoInput";
import NeoButton from "@/components/ui/NeoButton";
import productService from "@/services/productService";
import { toast } from "@/stores/toastStore";
import { getErrorMessage } from "@/lib/utils";

const TABS = [["restock", "Stok masuk"], ["opname", "Opname"], ["history", "Riwayat"]];
const TYPES = { sale: "Penjualan", cancel: "Pembatalan", restock: "Stok masuk", adjust: "Penyesuaian" };

/**
 * Props:
 *   product : produk yang dibuka (null = modal tertutup)
 *   onClose, onChanged (dipanggil setelah stok berubah)
 */
export default function StockModal({ product, onClose, onChanged }) {
  return (
    <NeoModal isOpen={!!product} onClose={onClose} title={product ? `Stok ${product.name}` : ""}>
      {product && <StockPanel key={product.id} product={product} onChanged={onChanged} />}
    </NeoModal>
  );
}

function StockPanel({ product, onChanged }) {
  const [tab, setTab]       = useState("restock");
  const [stock, setStock]   = useState(product.stock);
  const [amount, setAmount] = useState("");
  const [note, setNote]     = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError]   = useState("");
  const isOpname = tab === "opname";

  const switchTab = (next) => { setTab(next); setAmount(""); setNote(""); setError(""); };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const value = Number(amount);
    // Number("") = 0, jadi kolom kosong harus ditolak di sini
    if (amount.trim() === "" || !Number.isInteger(value) || value < (isOpname ? 0 : 1)) {
      setError(isOpname ? "Isi stok fisik dengan bilangan bulat, minimal 0." : "Isi jumlah dengan bilangan bulat, minimal 1.");
      return;
    }
    if (isOpname && !note.trim()) { setError("Catatan wajib diisi."); return; }

    setSaving(true);
    setError("");
    try {
      const res = isOpname
        ? await productService.opname(product.id, { actual_stock: value, note: note.trim() })
        : await productService.restock(product.id, { quantity: value, note: note.trim() || null });
      setStock(res.data.stock);
      setAmount("");
      setNote("");
      toast(res.message);
      onChanged?.();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally { setSaving(false); }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm">Stok saat ini: <span className="font-mono font-black">{stock}</span></p>

      <div className="flex gap-2 flex-wrap">
        {TABS.map(([key, label]) => (
          <button key={key} type="button" onClick={() => switchTab(key)} aria-pressed={tab === key}
            className={`px-3 py-1.5 text-sm font-bold border-2 border-brand-black ${tab === key ? "bg-brand-yellow" : "bg-white hover:bg-brand-yellow/30"}`}>
            {label}
          </button>
        ))}
      </div>

      {tab === "history" ? <History productId={product.id} /> : (
        <form onSubmit={handleSubmit} noValidate className="space-y-3">
          {error && <p className="text-sm text-red-600 font-semibold bg-red-50 p-3 border-2 border-red-300">{error}</p>}
          <NeoInput id="stock-amount" type="number" inputMode="numeric" min={isOpname ? "0" : "1"} required
            label={isOpname ? "Stok fisik hasil hitung" : "Jumlah masuk"}
            value={amount} onChange={(e) => setAmount(e.target.value)} />
          <NeoInput id="stock-note" maxLength={255} required={isOpname}
            label={isOpname ? "Catatan" : "Catatan (opsional)"}
            placeholder={isOpname ? "Contoh: hitung akhir bulan" : "Contoh: kiriman pemasok"}
            value={note} onChange={(e) => setNote(e.target.value)} />
          <NeoButton type="submit" disabled={saving} className="w-full">
            {saving ? "Menyimpan..." : isOpname ? "Simpan Opname" : "Tambah Stok"}
          </NeoButton>
        </form>
      )}
    </div>
  );
}

function History({ productId }) {
  const [rows, setRows]       = useState([]);
  const [page, setPage]       = useState(1);
  const [lastPage, setLast]   = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState("");

  const load = useCallback(async (next) => {
    setLoading(true);
    setError("");
    try {
      const res = await productService.getMovements(productId, { page: next });
      setRows((prev) => (next === 1 ? res.data : [...prev, ...res.data]));
      setPage(next);
      setLast(res.meta.last_page);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally { setLoading(false); }
  }, [productId]);

  useEffect(() => { load(1); }, [load]);

  return (
    <div className="space-y-2">
      {error && <p className="text-sm text-red-600 font-semibold">{error}</p>}
      {!loading && !error && rows.length === 0 && <p className="text-sm text-brand-muted">Belum ada perubahan stok.</p>}
      <ul className="space-y-2">
        {rows.map((m) => (
          <li key={m.id} className="border-2 border-brand-black rounded-md p-3 text-sm">
            <div className="flex justify-between gap-3">
              <span className="font-bold">{TYPES[m.type] ?? m.type}</span>
              <span className="font-mono font-black">{m.before_stock} → {m.after_stock}</span>
            </div>
            <p className="text-xs text-brand-muted">{m.created_at}{m.user ? ` · ${m.user}` : ""}</p>
            {m.note && <p className="text-xs break-words">{m.note}</p>}
          </li>
        ))}
      </ul>
      {loading && <p className="text-sm text-brand-muted">Memuat...</p>}
      {!loading && page < lastPage && (
        <NeoButton size="sm" variant="secondary" onClick={() => load(page + 1)}>Muat lebih banyak</NeoButton>
      )}
    </div>
  );
}
