/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "var(--background)",
        foreground: "var(--foreground)",
        // Palet SiKasirAI. Nilainya ada di src/app/globals.css (:root) sebagai triplet RGB,
        // supaya modifier opacity (bg-brand-black/50) tetap bekerja.
        // Peta nama lama -> peran baru: lihat komentar di :root globals.css.
        brand: {
          yellow:  "rgb(var(--yellow-rgb) / <alpha-value>)",  // aksen karamel: pilihan aktif & sorotan
          primary: "rgb(var(--yellow-rgb) / <alpha-value>)",  // alias brand-yellow untuk kode baru
          black:   "rgb(var(--text-rgb) / <alpha-value>)",    // espresso: teks; bg & border di-override di bawah
          cream:   "rgb(var(--bg-rgb) / <alpha-value>)",      // latar halaman
          gray:    "rgb(var(--surface-rgb) / <alpha-value>)", // permukaan
          bg:      "rgb(var(--bg-rgb) / <alpha-value>)",
          surface: "rgb(var(--surface-rgb) / <alpha-value>)",
          text:    "rgb(var(--text-rgb) / <alpha-value>)",
          muted:   "rgb(var(--muted-rgb) / <alpha-value>)",
          deep:    "rgb(var(--ink-rgb) / <alpha-value>)",
          sand:    "rgb(var(--sand-rgb) / <alpha-value>)",
          rust:    "rgb(var(--rust-rgb) / <alpha-value>)",
        },
        // "white" dipakai sebagai teks di atas latar gelap -> krem (token --on-dark)
        white: "rgb(var(--on-dark-rgb) / <alpha-value>)",
        // Warna SEMANTIK: pakai ini untuk makna, bukan hex / palet bawaan Tailwind
        success: "rgb(var(--success-rgb) / <alpha-value>)", // berhasil, lunas, aman
        danger:  "rgb(var(--danger-rgb) / <alpha-value>)",  // error, bahaya, hapus
        warning: "rgb(var(--warning-rgb) / <alpha-value>)", // peringatan, stok menipis
        info:    "rgb(var(--info-rgb) / <alpha-value>)",    // informasi netral
        accent:  "rgb(var(--accent-rgb) / <alpha-value>)",  // aksen sekunder (dekorasi, grafik)
        // Teks redup. Contoh: text-ink-muted
        ink: { muted: "rgb(var(--muted-rgb) / <alpha-value>)" },
      },
      // Satu nama, peran berbeda per properti (supaya class lama tetap benar):
      backgroundColor: {
        white: "rgb(var(--surface-rgb) / <alpha-value>)", // bg-white = permukaan kartu/input
        brand: { black: "rgb(var(--ink-rgb) / <alpha-value>)" }, // bg-brand-black = latar terdalam
      },
      borderColor: {
        brand: { black: "rgb(var(--line-rgb) / <alpha-value>)" }, // border-brand-black = garis halus
      },
      divideColor: {
        brand: { black: "rgb(var(--line-rgb) / <alpha-value>)" },
      },
      // SKALA TIPOGRAFI: pakai ini, jangan text-4xl/text-5xl ad hoc untuk judul.
      //   display: judul hero/CTA besar · h1: judul halaman aplikasi · h2: judul section landing
      //   h3: judul kartu besar · h4: judul kartu kecil · body/small/caption: teks isi
      fontSize: {
        display: ["clamp(2.25rem, 1.2rem + 3.4vw, 3.375rem)", { lineHeight: "1.08", letterSpacing: "-0.02em", fontWeight: "500" }],
        h1:      ["clamp(1.5rem, 1.1rem + 1.4vw, 2rem)",       { lineHeight: "1.15", letterSpacing: "-0.01em", fontWeight: "500" }],
        h2:      ["clamp(2rem, 1.2rem + 2.6vw, 3rem)",         { lineHeight: "1.1",  letterSpacing: "-0.015em", fontWeight: "500" }],
        h3:      ["1.5rem",   { lineHeight: "1.2", fontWeight: "500" }],
        h4:      ["1.125rem", { lineHeight: "1.3", fontWeight: "600" }],
        body:    ["1rem",     { lineHeight: "1.6" }],
        small:   ["0.875rem", { lineHeight: "1.5" }],
        caption: ["0.75rem",  { lineHeight: "1.4" }],
      },
      fontFamily: {
        // Nama lama dipertahankan. Judul h1-h3 otomatis serif (globals.css).
        serif: ["Newsreader", "Georgia", "serif"],
        sans: ["Figtree", "system-ui", "sans-serif"],
        grotesk: ["Figtree", "system-ui", "sans-serif"],
        mono: ["Figtree", "system-ui", "sans-serif"], // angka: lihat .font-mono di globals.css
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
        // Bayangan offset lama sudah transparan (token --shadow); kode baru pakai shadow-lift
        lift:         "var(--lift)",
        neo:          "4px 4px 0px var(--shadow)",
        "neo-lg":     "8px 8px 0px var(--shadow)",
        "neo-sm":     "2px 2px 0px var(--shadow)",
        "neo-yellow": "none",
      },
      // Semua border "tebal" lama jadi garis tipis
      borderWidth: {
        2: "1px",
        3: "1px",
      },
      fontWeight: { black: "700", extrabold: "700" },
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
  plugins: [],
};
