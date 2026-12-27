// ============================================================
// theme.js, gaya bersama KHUSUS landing page
//
// Bentuknya meniru buku kas dan struk: garis tipis, sudut tegas, tanpa
// kartu. Sudut membulat hanya untuk benda yang bisa ditekan.
// Warna landing memakai awalan `lp-` di tailwind.config.js, terpisah dari
// token brand-* milik aplikasi, jadi mengubah landing tidak mengubah
// dashboard atau kasir. Aturan pemakaian: frontend/DESIGN_SYSTEM.md bagian 8.
// ============================================================

import { Gabarito, Schibsted_Grotesk } from "next/font/google";

// Font judul dan font isi. Lewat next/font supaya hanya dimuat di halaman yang memakainya.
const gabarito = Gabarito({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  display: "swap",
  variable: "--font-lp",
});
const schibsted = Schibsted_Grotesk({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-lp-body",
});

/** Pasang di elemen terluar halaman/komponen landing (font, warna dasar, warna fokus). */
export const landingRoot = `landing ${gabarito.variable} ${schibsted.variable}`;

/** Lebar isi dan jarak tepi yang sama di semua section. */
export const container = "mx-auto w-full max-w-[1240px] px-[18px] sm:px-8 lg:px-10";

/** Judul section. */
export const headingClass =
  "font-lp font-extrabold text-[36px] md:text-[48px] lg:text-[60px] leading-[1.02] tracking-[-0.025em] text-balance";

const BUTTONS = {
  sun:          "bg-lp-sun text-lp-forest hover:bg-lp-sun/85",             // aksi utama
  outlineDark:  "border-2 border-lp-forest text-lp-forest hover:bg-lp-forest hover:text-lp-cream", // di latar terang
  outlineLight: "border-2 border-lp-line-dark text-lp-cream hover:border-lp-cream",                // di latar gelap
};

/**
 * lpButton, class tombol landing (untuk <Link>, <a>, dan <button>).
 * Ukuran (min-h, px, text) dikirim lewat `size` supaya tidak bentrok.
 */
export function lpButton(variant = "sun", size = "min-h-[52px] px-6 text-lg") {
  return `inline-flex items-center justify-center gap-2 rounded-[10px] font-lp font-bold transition-colors ${size} ${BUTTONS[variant]}`;
}
