// ============================================================
// LogoMark, ikon brand SiKasirAI
//
// Ubin karamel dengan sudut kanan bawah terpotong seperti struk yang
// disobek, berisi huruf K krem. Geometrinya SAMA dengan app/icon.svg,
// favicon, apple-icon, ikon PWA, dan opengraph-image; kalau diubah,
// render ulang semua file itu juga.
//
// Dibuat sebagai SVG vektor (bukan file gambar) supaya:
//  - tajam di semua ukuran (favicon kecil s/d hero besar)
//  - ringan, tanpa request gambar
//  - karamel terbaca di latar krem maupun espresso
//
// Dipakai di: LandingNavbar, Sidebar, login, register, footer, kasir layout.
// ============================================================

/**
 * Props:
 *   size     : ukuran logo dalam px (default: 36)
 *   className: class Tailwind tambahan
 *   title    : teks aria-label (default: "SiKasirAI")
 *   ...props : diteruskan ke elemen <svg>
 */
export default function LogoMark({ size = 36, className = "", title = "SiKasirAI", ...props }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg"
      role="img" aria-label={title} className={`shrink-0 ${className}`} {...props}>
      <path d="M8 31Q8 8 31 8h38q23 0 23 23v42H73v19H31Q8 92 8 69Z" fill="#B87845" />
      <path d="M28 28h12v16l13-16h14L51 50l18 22H55L40 56v16H28Z" fill="#FFF6EC" />
    </svg>
  );
}
