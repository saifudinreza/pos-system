// ============================================================
// LogoMark, Ikon brand SiKasirAI (huruf "K" + kilau AI)
//
// Analogi: ini "wajah" brand. Ubin hijau hutan bergaris emas berisi
// huruf K emas, dengan kilau bintang di kanan atas sebagai isyarat
// sisi AI-nya. Geometrinya SAMA dengan app/icon.svg, favicon,
// apple-icon, ikon PWA, dan logo di opengraph-image; kalau diubah,
// render ulang semua file itu juga.
//
// Dibuat sebagai SVG vektor (bukan file gambar) supaya:
//  - tajam di semua ukuran (favicon kecil s/d hero besar)
//  - ringan, tanpa request gambar
//  - garis emas membuatnya tetap menonjol di latar gelap & terang
//
// Dipakai di: LandingNavbar, Sidebar, login, register, footer,
// kasir layout, menggantikan kotak "K" versi CSS lama.
// ============================================================

import { useId } from "react";

// Warna brand (dikunci agar konsisten di mana pun dipakai)
const GOLD       = "#D8C28A"; // brand-yellow (aksen emas)
const GOLD_LIGHT = "#F3E4B5"; // emas muda untuk kilau
const GREEN_TOP  = "#2A5E4F"; // gradasi ubin, sudut kiri atas
const GREEN_BOT  = "#0F2A24"; // brand-bg, sudut kanan bawah

/**
 * LogoMark, SVG logo SiKasirAI (ubin hijau + "K" emas + kilau AI).
 *
 * Props:
 *   size     : ukuran logo dalam px (default: 36)
 *   className: class Tailwind tambahan (mis. efek hover rotate)
 *   title    : teks aria-label & <title> (default: "SiKasirAI")
 *   ...props : diteruskan ke elemen <svg>
 */
export default function LogoMark({ size = 36, className = "", title = "SiKasirAI", ...props }) {
  // id gradien unik per instance: logo bisa muncul beberapa kali di satu halaman
  // (mis. navbar mobile yang disembunyikan + sidebar), id kembar bisa bikin isi kosong.
  const gradId = `kasirai-logo-${useId().replace(/:/g, "")}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={title}
      className={className}
      {...props}
    >
      <title>{title}</title>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={GREEN_TOP} />
          <stop offset="1" stopColor={GREEN_BOT} />
        </linearGradient>
      </defs>

      {/* Ubin membulat hijau dengan garis tepi emas */}
      <rect x="6" y="6" width="88" height="88" rx="24" fill={`url(#${gradId})`} stroke={GOLD} strokeWidth="4" />

      {/* Huruf "K" tebal, digambar sebagai path agar tetap tajam
          dan tidak bergantung pada font yang ter-load. */}
      <path
        d="M25 27 L38 27 L38 44 L52 27 L67 27 L50 49 L69 73 L54 73 L38 55 L38 73 L25 73 Z"
        fill={GOLD}
        stroke={GOLD}
        strokeWidth="2.5"
        strokeLinejoin="round"
      />

      {/* Kilau AI: bintang empat sudut + titik kecil */}
      <path d="M80 11 Q81.6 20.4 91 22 Q81.6 23.6 80 33 Q78.4 23.6 69 22 Q78.4 20.4 80 11 Z" fill={GOLD_LIGHT} />
      <circle cx="89" cy="38" r="2.6" fill={GOLD_LIGHT} />
    </svg>
  );
}
