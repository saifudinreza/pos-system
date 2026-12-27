/** @type {import('tailwindcss').Config} */
const twColors = require("tailwindcss/colors");

// TEMA GELAP: skala palet berwarna dibalik (50<->950, 100<->900, ..., 700<->300).
// Kotak info lama "bg-red-50 + text-red-700" (terang) otomatis jadi tint gelap + teks terang,
// tanpa mengubah puluhan file. Abu-abu (gray/neutral) TIDAK dibalik.
const INVERT_HUES = ["red", "orange", "amber", "yellow", "lime", "green", "emerald", "teal",
  "cyan", "sky", "blue", "indigo", "violet", "purple", "fuchsia", "pink", "rose"];
const invert = (scale) => {
  const keys = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"];
  return Object.fromEntries(keys.map((k, i) => [k, scale[keys[keys.length - 1 - i]]]));
};
const darkPalette = Object.fromEntries(INVERT_HUES.map((h) => [h, invert(twColors[h])]));

module.exports = {
  content: [
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        ...darkPalette,
        background: "var(--background)",
        foreground: "var(--foreground)",
        // Palet KasirAI. Nilainya ada di src/app/globals.css (:root) sebagai triplet RGB,
        // supaya modifier opacity (bg-brand-black/50) tetap bekerja.
        // Tema gelap: lihat komentar di :root globals.css untuk peta nama lama -> peran baru.
        brand: {
          yellow:  "rgb(var(--yellow-rgb) / <alpha-value>)",  // aksen emas (10%): CTA utama & penanda aktif
          primary: "rgb(var(--yellow-rgb) / <alpha-value>)",  // alias brand-yellow untuk kode baru
          black:   "rgb(var(--text-rgb) / <alpha-value>)",    // TEKS (krem); bg & border di-override di bawah
          cream:   "rgb(var(--bg-rgb) / <alpha-value>)",      // latar halaman (60%)
          gray:    "rgb(var(--surface-rgb) / <alpha-value>)", // permukaan (30%)
          bg:      "rgb(var(--bg-rgb) / <alpha-value>)",
          surface: "rgb(var(--surface-rgb) / <alpha-value>)",
          text:    "rgb(var(--text-rgb) / <alpha-value>)",
          muted:   "rgb(var(--muted-rgb) / <alpha-value>)",
          deep:    "rgb(var(--ink-rgb) / <alpha-value>)",
        },
        // "white" dipakai sebagai teks di atas latar gelap -> krem (token --on-dark, tetap krem
        // juga di tema terang .theme-kasir, karena header/tombol gelap tetap gelap di sana)
        white: "rgb(var(--on-dark-rgb) / <alpha-value>)",
        // Warna SEMANTIK: pakai ini untuk makna, bukan hex / palet bawaan Tailwind
        success: "rgb(var(--success-rgb) / <alpha-value>)", // berhasil, lunas, aman
        danger:  "rgb(var(--danger-rgb) / <alpha-value>)",  // error, bahaya, hapus
        warning: "rgb(var(--warning-rgb) / <alpha-value>)", // peringatan, stok menipis
        info:    "rgb(var(--info-rgb) / <alpha-value>)",    // informasi netral
        accent:  "rgb(var(--accent-rgb) / <alpha-value>)",  // aksen sekunder (dekorasi, grafik)
        // LANDING PAGE saja (components/landing). Aturan: DESIGN_SYSTEM.md bagian 8.
        lp: {
          forest: "#0F2A24", night: "#081E19", leaf: "#4F8573", // hijau: latar gelap & teks, footer, batang grafik
          paper: "#FFFFFF", sage: "#E4ECE7",                    // latar terang
          sun: "#F4C542",                                       // aksi utama & bagian AI
          cream: "#F2EEE3", mist: "#C9D6CF",                    // teks di latar gelap
          body: "#35524A",                                      // teks pendukung di latar terang
          line: "#C5D3CB", "line-dark": "#5E7A70",              // garis di latar terang / gelap
          chat: "#D9F5D0", paid: "#0B7A53",                     // gelembung WhatsApp, cap lunas
          alert: "#C8452F", "alert-soft": "#F9D9D2", "alert-dark": "#8E2413", // garis buku kas, stok menipis
        },
        // Teks redup. Contoh: text-ink-muted
        ink: { muted: "rgb(var(--muted-rgb) / <alpha-value>)" },
      },
      // Satu nama, peran berbeda per properti (supaya class lama tetap benar di tema gelap):
      backgroundColor: {
        white: "rgb(var(--surface-rgb) / <alpha-value>)", // bg-white = permukaan kartu/input
        brand: { black: "rgb(var(--ink-rgb) / <alpha-value>)" }, // bg-brand-black = latar terdalam
      },
      borderColor: {
        brand: { black: "rgb(var(--muted-rgb) / <alpha-value>)" }, // border-brand-black = garis sage
      },
      divideColor: {
        brand: { black: "rgb(var(--muted-rgb) / <alpha-value>)" },
      },
      // SKALA TIPOGRAFI: pakai ini, jangan text-4xl/text-5xl ad hoc untuk judul.
      //   display: judul hero/CTA besar · h1: judul halaman aplikasi · h2: judul section landing
      //   h3: judul kartu besar · h4: judul kartu kecil · body/small/caption: teks isi
      fontSize: {
        display: ["clamp(2.25rem, 1.2rem + 3.4vw, 3.375rem)", { lineHeight: "1.08", letterSpacing: "-0.02em", fontWeight: "900" }],
        h1:      ["clamp(1.5rem, 1.1rem + 1.4vw, 2rem)",       { lineHeight: "1.15", letterSpacing: "-0.01em", fontWeight: "900" }],
        h2:      ["clamp(2rem, 1.2rem + 2.6vw, 3rem)",         { lineHeight: "1.1",  letterSpacing: "-0.015em", fontWeight: "900" }],
        h3:      ["1.5rem",   { lineHeight: "1.2", fontWeight: "900" }],
        h4:      ["1.125rem", { lineHeight: "1.3", fontWeight: "800" }],
        body:    ["1rem",     { lineHeight: "1.6" }],
        small:   ["0.875rem", { lineHeight: "1.5" }],
        caption: ["0.75rem",  { lineHeight: "1.4" }],
      },
      fontFamily: {
        // Space Grotesk: font tebal & modern untuk heading
        grotesk: ['"Space Grotesk"', "sans-serif"],
        // Gabarito: judul landing page (dimuat di components/landing/theme.js)
        lp: ["var(--font-lp)", '"Space Grotesk"', "sans-serif"],
        // JetBrains Mono: font monospace untuk angka/kode
        mono: ['"JetBrains Mono"', "monospace"],
      },
      // Radius dari token CSS (--radius-*), lihat globals.css. rounded-neo = 10px, dst.
      borderRadius: {
        // Skala bawaan disesuaikan: rounded-md (paling banyak dipakai) = token 10px.
        sm:       "4px",
        DEFAULT:  "var(--radius-sm)",
        md:       "var(--radius)",
        "neo-sm": "var(--radius-sm)",
        neo:      "var(--radius)",
        "neo-lg": "var(--radius-lg)",
        "neo-xl": "var(--radius-xl)",
      },
      boxShadow: {
        // Shadow khas neobrutalist, seperti stiker yang ditempel miring di kertas
        // Tidak ada blur (0px), hanya offset → kesan 3D yang tegas dan grafis
        neo:          "4px 4px 0px var(--shadow)",
        "neo-lg":     "8px 8px 0px var(--shadow)",
        "neo-sm":     "2px 2px 0px var(--shadow)",
        "neo-yellow": "4px 4px 0px var(--yellow)",
      },
      borderWidth: {
        3: "3px",
      },
      keyframes: {
        float: {
          "0%, 100%": { transform: "translateY(0px)" },
          "50%":      { transform: "translateY(-10px)" },
        },
        slideIn: {
          from: { transform: "translateX(100%)" },
          to:   { transform: "translateX(0)" },
        },
        fadeIn: {
          from: { opacity: "0", transform: "translateY(8px)" },
          to:   { opacity: "1", transform: "translateY(0)" },
        },
        shimmer: {
          "0%":   { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
        pulse2: {
          "0%, 100%": { opacity: "1" },
          "50%":      { opacity: ".4" },
        },
      },
      animation: {
        float:   "float 3s ease-in-out infinite",
        slideIn: "slideIn 0.2s ease-out",
        fadeIn:  "fadeIn 0.25s ease-out both",
        shimmer: "shimmer 1.5s infinite linear",
        pulse2:  "pulse2 2s ease-in-out infinite",
      },
      transitionTimingFunction: {
        neo: "cubic-bezier(0.2, 0, 0, 1)",
      },
    },
  },
  plugins: [
    // Tema terang .theme-kasir: kembalikan palet ASLI (tidak dibalik) untuk hue yang dipakai di
    // kasir, supaya kotak info/badge (bg-red-50 + text-red-700) tetap terang di latar sage.
    function kasirLightPalette({ addComponents }) {
      const hues = ["red", "orange", "amber", "yellow", "green", "blue", "purple"];
      const props = { bg: "background-color", text: "color", border: "border-color" };
      const variants = [["", ""], ["hover\\:", ":hover"], ["focus\\:", ":focus"]];
      const rules = {};
      for (const hue of hues) {
        for (const [shade, value] of Object.entries(twColors[hue])) {
          for (const [prefix, prop] of Object.entries(props)) {
            for (const [esc, pseudo] of variants) {
              rules[`.theme-kasir .${esc}${prefix}-${hue}-${shade}${pseudo}`] = { [prop]: value };
            }
          }
        }
      }
      addComponents(rules);
    },
  ],
};
