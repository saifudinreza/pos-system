// ============================================================
// not-found.jsx, Halaman 404 (URL tidak ditemukan)
//
// Analogi: "ruang tunggu" gedung, user yang nyasar ke halaman
// yang tidak ada diarahkan ke sini, lengkap dengan tombol
// kembali ke beranda. Desain neobrutal sesuai design system.
// ============================================================

import Link from "next/link";
import { neoButtonClass } from "@/components/ui/NeoButton";

export default function NotFound() {
  return (
    <div className="min-h-screen bg-brand-cream flex items-center justify-center px-4">
      <div className="text-center">
        <div
          className="inline-block bg-brand-yellow rounded-2xl px-6 py-4 mb-6"
        >
          <p className="font-black text-6xl font-mono">404</p>
        </div>
        <h1 className="text-2xl font-black font-grotesk mb-2">Halaman Tidak Ditemukan</h1>
        <p className="text-brand-black/50 font-medium mb-6">Halaman yang kamu cari tidak ada atau telah dipindahkan.</p>
        <Link
          href="/"
          className={neoButtonClass({ variant: "cta" })}
        >
          ← Kembali ke Beranda
        </Link>
      </div>
    </div>
  );
}
