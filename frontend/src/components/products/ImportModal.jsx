"use client";

// ImportModal, unduh template, periksa file (pratinjau), lalu impor produk.

import { useState } from "react";
import NeoModal  from "@/components/ui/NeoModal";
import NeoButton from "@/components/ui/NeoButton";
import productService from "@/services/productService";
import { triggerFileDownload } from "@/services/reportService";
import { toast } from "@/stores/toastStore";
import { formatCurrency, getErrorMessage } from "@/lib/utils";

const PREVIEW_ROWS = 20;

export default function ImportModal({ isOpen, onClose, onImported }) {
  return (
    <NeoModal isOpen={isOpen} onClose={onClose} title="Impor Produk" size="lg">
      <ImportPanel onClose={onClose} onImported={onImported} />
    </NeoModal>
  );
}

function ImportPanel({ onClose, onImported }) {
  const [file, setFile]       = useState(null);
  const [preview, setPreview] = useState(null); // hasil pemeriksaan (dry run)
  const [busy, setBusy]       = useState(false);
  const [error, setError]     = useState("");
  const ready = preview && preview.errors.length === 0;
  // "15.000" bisa terbaca 15 oleh Excel berbahasa Inggris, dan itu tidak terlihat dari filenya
  const cheap = ready ? preview.rows.filter((r) => r.price < 100) : [];

  const run = async (action) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err) {
      // Data toko bisa berubah antara periksa dan simpan: tampilkan error barisnya
      const data = err.response?.data?.data;
      if (data?.errors) setPreview(data);
      setError(getErrorMessage(err));
    } finally { setBusy(false); }
  };

  const handleTemplate = () => run(async () => {
    triggerFileDownload(await productService.importTemplate(), "template-produk.xlsx");
  });

  const handleCheck = () => run(async () => {
    const res = await productService.importProducts(file, true);
    setPreview(res.data);
  });

  const handleImport = () => run(async () => {
    const res = await productService.importProducts(file, false);
    toast(res.message);
    onImported?.();
    onClose();
  });

  return (
    <div className="space-y-4 text-sm">
      <div className="space-y-2">
        <p>Isi template, satu produk per baris, maksimal 1.000 baris (xlsx atau csv, 2 MB). Tulis angka tanpa titik atau koma, contoh 15000. Harga modal dan minimal stok boleh kosong.</p>
        <NeoButton size="sm" variant="secondary" onClick={handleTemplate} disabled={busy}>Unduh template</NeoButton>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="import-file" className="font-bold">File produk</label>
        <input id="import-file" type="file" accept=".xlsx,.csv" disabled={busy}
          onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(null); setError(""); }} />
      </div>

      {error && <p className="font-semibold text-red-600 bg-red-50 p-3 border-2 border-red-300">{error}</p>}

      {preview && (
        <div className="space-y-3">
          <p className="font-bold">
            {preview.total} produk terbaca
            {preview.new_categories.length > 0 && `, kategori baru: ${preview.new_categories.join(", ")}`}
          </p>

          {preview.errors.length > 0 ? (
            <ul className="max-h-60 overflow-y-auto space-y-1 border-2 border-red-300 bg-red-50 p-3 text-red-700">
              {preview.errors.map((e) => (
                <li key={e.row ?? e.messages[0]}>
                  {e.row && <span className="font-bold">Baris {e.row}: </span>}{e.messages.join(" ")}
                </li>
              ))}
            </ul>
          ) : (
            <>
              <p>Cek harga dan stok di bawah sebelum mengimpor.</p>
              {cheap.length > 0 && (
                <p role="alert" className="font-semibold text-orange-900 bg-orange-100 p-3 rounded-md">
                  {cheap.length} produk berharga di bawah Rp 100 (baris {cheap.slice(0, 10).map((r) => r.row).join(", ")}{cheap.length > 10 && ", ..."}). Kalau salah, tulis angkanya tanpa titik di Excel, contoh 15000.
                </p>
              )}
              <ul className="max-h-60 overflow-y-auto border-2 border-brand-black rounded-md divide-y divide-brand-black/30">
                {preview.rows.slice(0, PREVIEW_ROWS).map((r) => (
                  <li key={r.row} className="p-2 flex justify-between gap-3">
                    <span className="min-w-0 break-words">{r.name} <span className="text-brand-muted">({r.sku}, {r.category})</span></span>
                    <span className="shrink-0 text-right font-mono">{formatCurrency(r.price)}<br />stok {r.stock}</span>
                  </li>
                ))}
              </ul>
              {preview.total > PREVIEW_ROWS && <p className="text-brand-muted">dan {preview.total - PREVIEW_ROWS} produk lainnya.</p>}
            </>
          )}
        </div>
      )}

      <div className="flex justify-end gap-3">
        {ready ? (
          <NeoButton onClick={handleImport} disabled={busy}>
            {busy ? "Mengimpor..." : `Impor ${preview.total} produk`}
          </NeoButton>
        ) : (
          <NeoButton onClick={handleCheck} disabled={busy || !file}>
            {busy ? "Memeriksa..." : "Periksa file"}
          </NeoButton>
        )}
      </div>
    </div>
  );
}
