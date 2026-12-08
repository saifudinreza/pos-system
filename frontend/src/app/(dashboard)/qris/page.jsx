"use client";

// ============================================================
// QrisPage, menu "QRIS Toko"
//
// Untuk toko yang belum punya akun Midtrans: unggah foto QRIS statis dari
// bank/e-wallet, lalu kasir menampilkannya ke pelanggan saat bayar.
// Hanya admin/developer yang bisa mengubah; peran lain hanya melihat.
// ============================================================

import { useEffect, useRef, useState } from "react";
import { QrCode, Upload, Trash2, CheckCircle2, AlertTriangle } from "lucide-react";
import NeoButton from "@/components/ui/NeoButton";
import qrisService from "@/services/qrisService";
import useAuthStore from "@/stores/authStore";
import { getErrorMessage } from "@/lib/utils";

const MAX_BYTES = 2 * 1024 * 1024; // sama dengan validasi backend

const STEPS = [
  "Siapkan foto atau file QRIS dari bank / e-wallet toko. Pastikan seluruh kode terlihat dan tidak buram.",
  "Unggah di halaman ini. Coba scan sekali dari HP lain untuk memastikan nama merchant-nya benar.",
  "Di Kasir, tekan tombol QRIS. Pelanggan scan lalu mengetik nominal sesuai total.",
  "Cek uang sudah masuk di aplikasi bank toko, baru konfirmasi lunas.",
];

export default function QrisPage() {
  const { user, fetchCurrentUser } = useAuthStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const inputRef = useRef(null);

  useEffect(() => {
    fetchCurrentUser();
  }, [fetchCurrentUser]);

  const canEdit = user?.role === "admin" || user?.role === "developer";
  const imageUrl = user?.qris_image_url;

  /** Jalankan aksi unggah/hapus, lalu muat ulang data user. */
  const run = async (action, message) => {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await action();
      await fetchCurrentUser();
      setSuccess(message);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // supaya file yang sama bisa dipilih lagi
    if (!file) return;
    if (file.size > MAX_BYTES) {
      setSuccess("");
      setError("Ukuran gambar maksimal 2 MB. Perkecil dulu lalu unggah lagi.");
      return;
    }
    await run(() => qrisService.upload(file), "QRIS toko berhasil disimpan.");
  };

  const handleRemove = async () => {
    if (!confirm("Hapus QRIS toko? Tombol QRIS di kasir akan hilang.")) return;
    await run(() => qrisService.remove(), "QRIS toko dihapus.");
  };

  return (
    <div className="space-y-6 page-fade">
      <div>
        <h2 className="text-h1 font-grotesk">QRIS Toko</h2>
        <p className="text-sm text-brand-black/50">
          Terima pembayaran QRIS pakai kode milik toko sendiri, tanpa akun Midtrans.
        </p>
      </div>

      <div className="grid lg:grid-cols-2 gap-6 items-start">
        {/* ── Kiri: gambar QRIS + aksi ── */}
        <div className="border-2 border-brand-black bg-white p-6 space-y-4" style={{ boxShadow: "4px 4px 0 var(--shadow)" }}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-brand-yellow border-2 border-brand-black flex items-center justify-center"
                style={{ boxShadow: "2px 2px 0 var(--shadow)" }}>
                <QrCode size={20} strokeWidth={2.5} />
              </div>
              <h3 className="font-black text-base font-grotesk">Foto QRIS</h3>
            </div>
            <span className={`text-xs font-black px-2 py-0.5 border-2 ${imageUrl ? "bg-green-100 border-green-400 text-green-700" : "bg-red-50 border-red-300 text-red-600"}`}>
              {imageUrl ? "Aktif di kasir" : "Belum diunggah"}
            </span>
          </div>

          {error && <p role="alert" className="text-sm text-red-600 font-semibold bg-red-50 p-3 border-2 border-red-300">{error}</p>}
          {success && (
            <p role="status" className="text-sm text-green-700 font-semibold bg-green-50 p-3 border-2 border-green-300 flex items-center gap-2">
              <CheckCircle2 size={14} /> {success}
            </p>
          )}

          {imageUrl ? (
            // Latar selalu putih (juga di tema gelap) supaya QR tetap bisa di-scan
            <div className="border-2 border-brand-black p-3" style={{ background: "#fff" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageUrl} alt="QRIS toko" className="w-full max-h-96 object-contain" />
            </div>
          ) : (
            <div className="border-2 border-dashed border-brand-black/30 py-14 px-4 flex flex-col items-center gap-2 text-center text-brand-black/40">
              <QrCode size={48} strokeWidth={1.5} />
              <p className="text-sm font-semibold">Belum ada foto QRIS</p>
              <p className="text-xs">JPG, PNG, atau WEBP, maksimal 2 MB</p>
            </div>
          )}

          {canEdit ? (
            <div className="flex flex-wrap gap-3">
              <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={handleFile} className="hidden" />
              <NeoButton loading={busy} onClick={() => inputRef.current?.click()}>
                <Upload size={14} /> {imageUrl ? "Ganti Foto" : "Unggah Foto QRIS"}
              </NeoButton>
              {imageUrl && (
                <NeoButton variant="danger" disabled={busy} onClick={handleRemove}>
                  <Trash2 size={14} /> Hapus
                </NeoButton>
              )}
            </div>
          ) : (
            <p className="text-xs text-brand-black/50">Hanya admin toko yang bisa mengubah QRIS.</p>
          )}
        </div>

        {/* ── Kanan: cara pakai ── */}
        <div className="border-2 border-brand-black bg-white p-6 space-y-4" style={{ boxShadow: "4px 4px 0 var(--shadow)" }}>
          <h3 className="font-black text-base font-grotesk">Cara pakai</h3>
          <ol className="space-y-3">
            {STEPS.map((step, i) => (
              <li key={step} className="flex gap-3 text-sm">
                <span className="shrink-0 w-6 h-6 bg-brand-yellow border-2 border-brand-black flex items-center justify-center font-black text-xs font-mono">
                  {i + 1}
                </span>
                <span className="text-brand-black/70">{step}</span>
              </li>
            ))}
          </ol>
          <p className="flex gap-2 text-xs font-semibold bg-yellow-50 border-2 border-yellow-400 text-yellow-800 p-3">
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
            Pembayaran ini tidak diverifikasi otomatis. Jangan hanya percaya screenshot dari pelanggan.
          </p>
        </div>
      </div>
    </div>
  );
}
