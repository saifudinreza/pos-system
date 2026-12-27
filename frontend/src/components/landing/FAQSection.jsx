// ============================================================
// FAQSection, Tanya jawab singkat di landing page (#faq)
//
// Semua jawaban disusun dari perilaku aplikasi yang sebenarnya
// (lihat backend/ & README). Kalau fitur atau harga berubah,
// perbarui jawaban di sini juga. Memakai <details> bawaan HTML,
// jadi bisa dibuka-tutup tanpa JavaScript dan ramah keyboard.
// ============================================================

import { Plus } from "lucide-react";
import { CONTACT } from "@/lib/contact";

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
 * FAQSection, daftar pertanyaan yang sering muncul sebelum orang mendaftar.
 * Tanpa props & state. Kontak diambil dari src/lib/contact.js.
 */
export default function FAQSection() {
  return (
    <section className="faq" id="faq">
      <div className="w">
        <div>
          <h2>Yang sering ditanyakan</h2>
          <p style={{ marginTop: 20, color: "var(--mute)" }}>
            Belum menemukan jawabannya?{" "}
            <a href={`https://wa.me/${CONTACT.whatsapp}`} target="_blank" rel="noopener noreferrer"
              style={{ color: "var(--rust)", fontWeight: 600, textDecoration: "underline", textUnderlineOffset: 3 }}>
              Tanya lewat WhatsApp
            </a>
          </p>
        </div>
        <div>
          {FAQS.map((item, i) => (
            <details key={item.q} open={i === 0}>
              <summary>{item.q}<Plus size={20} aria-hidden="true" style={{ flex: "none" }} /></summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
