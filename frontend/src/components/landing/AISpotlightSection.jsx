"use client";

// ============================================================
// AISpotlightSection (#ai), contoh tanya jawab dengan AI Assistant
//
// Pengunjung memilih satu dari tiga pertanyaan dan melihat contoh
// jawabannya. Jawaban sudah disiapkan (tidak memanggil AI) dan ditandai
// fiktif. Kuota Free harus sama dengan backend config/ai.php.
// ============================================================

import { useState } from "react";
import { container, headingClass } from "./theme";

const EXAMPLES = [
  {
    question: "Produk apa yang paling laku minggu ini?",
    answer: "Nasi Goreng Spesial, 188 porsi.",
    rows: [["Nasi Goreng Spesial", "188 porsi"], ["Kopi Susu Gula Aren", "164 gelas"], ["Es Teh Manis", "121 gelas"]],
    note: "Omzet Nasi Goreng Spesial minggu ini Rp 4.700.000.",
  },
  {
    question: "Stok mana yang harus dibeli lagi?",
    answer: "Kentang Goreng habis, Matcha Latte tinggal 3.",
    rows: [["Kentang Goreng", "Habis"], ["Matcha Latte", "Sisa 3"], ["Nasi Goreng Spesial", "Sisa 18"]],
    note: "Dahulukan dua barang pertama sebelum buka besok.",
  },
  {
    question: "Hari apa yang paling ramai?",
    answer: "Sabtu. Penjualannya hampir dua kali hari Senin.",
    rows: [["Sabtu", "100 order"], ["Minggu", "88 order"], ["Senin", "52 order"]],
    note: "Siapkan stok lebih banyak mulai Jumat sore.",
  },
];

export default function AISpotlightSection() {
  const [active, setActive] = useState(0);
  const example = EXAMPLES[active];

  return (
    <section id="ai" className="scroll-mt-20 bg-lp-sun">
      <div className={`${container} py-16 lg:py-28`}>
        <div className="grid gap-x-14 gap-y-5 lg:grid-cols-[1.35fr_1fr] lg:items-end">
          <h2 className={headingClass}>Daripada buka laporan, tanya saja</h2>
          <p className="max-w-[34em] text-lg">
            Asisten AI membaca ringkasan penjualan dan stok tokomu, lalu menjawab dalam Bahasa
            Indonesia. Pilih satu pertanyaan.
          </p>
        </div>

        <div className="mt-10 grid border-t-2 border-lp-forest lg:mt-14 lg:grid-cols-2">
          <div className="flex flex-col lg:border-r-2 lg:border-lp-forest">
            {EXAMPLES.map((e, i) => (
              <button
                key={e.question}
                type="button"
                onClick={() => setActive(i)}
                aria-pressed={i === active}
                className={`flex-1 border-b-2 border-lp-forest px-4 py-5 text-left font-lp text-[22px] font-bold leading-tight transition-colors sm:px-6 lg:text-[30px] ${
                  i === active ? "bg-lp-forest text-lp-sun" : "hover:bg-lp-forest/10"
                }`}
              >
                {e.question}
              </button>
            ))}
          </div>
          <div aria-live="polite" className="flex min-h-[340px] flex-col border-b-2 border-lp-forest py-7 lg:pl-10">
            <p className="max-w-[18em] text-[22px] font-medium leading-snug lg:text-[26px]">{example.answer}</p>
            <table className="mt-6 w-full text-lg">
              <tbody>
                {example.rows.map(([name, value]) => (
                  <tr key={name} className="border-t border-lp-forest/40">
                    <th scope="row" className="py-2.5 text-left font-normal">{name}</th>
                    <td className="py-2.5 text-right font-bold">{value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-auto pt-5">{example.note}</p>
          </div>
        </div>
        <p className="mt-5 max-w-[60em] text-[15px]">
          Contoh percakapan dengan data Kopi Senja. Paket Free dapat 5 pertanyaan per bulan. Jawaban AI
          bisa keliru, jadi cek angka penting di Laporan.
        </p>
      </div>
    </section>
  );
}
