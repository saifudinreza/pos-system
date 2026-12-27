// ============================================================
// FAQSection, Tanya jawab singkat di landing page (#faq)
//
// Semua jawaban disusun dari perilaku aplikasi yang sebenarnya
// (lihat backend/ & README). Kalau fitur atau harga berubah,
// perbarui jawaban di sini juga. Memakai <details> bawaan HTML,
// jadi bisa dibuka-tutup tanpa JavaScript dan ramah keyboard.
// ============================================================

import { Plus } from "lucide-react";
import { container, headingClass } from "./theme";
import { waLink } from "@/lib/contact";

const FAQS = [
  {
    q: "Apakah SiKasirAI benar-benar gratis?",
    a: "Paket Free gratis tanpa batas waktu dan tanpa kartu kredit. Kamu bisa memakai kasir tunai dan QRIS toko, hingga 50 produk dan 15 kategori, transaksi tanpa batas, laporan harian dan bulanan, serta 5 pertanyaan AI per bulan. Fitur lanjutan ada di paket berbayar.",
  },
  {
    q: "Apa bedanya paket Free dan Pro?",
    a: "Pro (Rp 129.000 per bulan) membuka pembayaran QRIS dan e-wallet otomatis lewat Midtrans, produk dan kategori tanpa batas, unduh laporan PDF dan Excel, serta 10 pertanyaan AI per hari. Paket Free menerima tunai dan QRIS milik toko sendiri yang dicek manual oleh kasir.",
  },
  {
    q: "Bagaimana cara menerima pembayaran QRIS atau e-wallet?",
    a: "Dengan paket Pro. Pembayaran digital diproses lewat Midtrans (QRIS, GoPay, OVO, Virtual Account, dan kartu kredit). Kamu bisa menghubungkan akun Midtrans milikmu sendiri di halaman Profil.",
  },
  {
    q: "Apakah struk bisa dikirim ke WhatsApp pelanggan?",
    a: "Bisa. Isi nomor HP pelanggan di kasir, dan struk digital terkirim otomatis ke WhatsApp begitu pembayaran lunas. Kalau nomornya tidak diisi, struk tetap bisa dicetak.",
  },
  {
    q: "Bagaimana AI Assistant menjawab pertanyaanku?",
    a: "AI membaca ringkasan penjualan (hari ini, minggu ini, bulan ini) dan stok tokomu, lalu menjawab dalam Bahasa Indonesia. Untuk itu, ringkasan data tokomu dikirim ke penyedia layanan AI. Jawaban AI bisa saja keliru, jadi cek angka penting di halaman Laporan.",
  },
  {
    q: "Apakah data tokoku terpisah dari toko lain?",
    a: "Ya. Setiap toko punya data sendiri dan tidak bisa melihat data toko lain. Kata sandi disimpan dalam bentuk ter-hash, dan kunci Midtrans disimpan terenkripsi. Detailnya ada di Kebijakan Privasi.",
  },
  {
    q: "Bisa dipakai di HP atau tablet?",
    a: "SiKasirAI adalah aplikasi web, jadi dibuka lewat browser. Kamu bisa memakainya di laptop, tablet, atau HP tanpa memasang aplikasi.",
  },
  {
    q: "Bagaimana sistem pembayaran langganan Pro?",
    a: "Langganan dibayar per periode (bulanan atau tahunan) lewat Midtrans. Tidak ada penarikan otomatis dari kartu atau rekeningmu. Untuk bantuan tagihan atau pembatalan, hubungi kami lewat WhatsApp.",
  },
];

/**
 * FAQSection, pertanyaan yang sering muncul sebelum orang mendaftar.
 * Tanpa props & state. Kontak diambil dari src/lib/contact.js.
 */
export default function FAQSection() {
  return (
    <section id="faq" className="scroll-mt-20 bg-lp-sage">
      <div className={`${container} py-16 lg:py-28 grid gap-9 lg:grid-cols-[1fr_2fr] lg:gap-[72px]`}>
        <div>
          <h2 className={headingClass}>Sebelum kamu daftar</h2>
          <p className="mt-[18px] max-w-[24em] text-lp-body">
            Belum ketemu jawabannya?{" "}
            <a href={waLink()} target="_blank" rel="noopener noreferrer" className="font-bold text-lp-forest underline underline-offset-2">
              Tanya lewat WhatsApp
            </a>
          </p>
        </div>
        <div>
          {FAQS.map((item) => (
            <details key={item.q} className="group border-t border-lp-forest/40 last:border-b">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-[18px] font-lp text-xl font-bold leading-snug [&::-webkit-details-marker]:hidden">
                {item.q}
                <Plus size={22} strokeWidth={2.5} aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-45" />
              </summary>
              <p className="max-w-[40em] pb-6 text-lp-body">{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
