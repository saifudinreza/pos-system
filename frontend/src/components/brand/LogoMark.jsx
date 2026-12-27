// ============================================================
// LogoMark, ikon brand SiKasirAI
//
// Huruf K di ubin espresso: batangnya struk krem yang ujungnya disobek,
// lengannya lengkung karamel yang senada dengan serif Newsreader di
// wordmark. Geometrinya SAMA dengan app/icon.svg, favicon, apple-icon,
// ikon PWA, public/logo/*, dan opengraph-image; kalau diubah, render
// ulang semua file itu juga.
//
// Dibuat sebagai SVG vektor (bukan file gambar) supaya:
//  - tajam di semua ukuran (favicon kecil s/d hero besar)
//  - ringan, tanpa request gambar
//  - terbaca di latar krem maupun espresso (di espresso ubinnya melebur,
//    huruf K-nya tetap utuh)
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
      <rect width="100" height="100" rx="25" fill="#22140D" />
      <path d="M19 19H40V83L33 75L26 83L19 75Z" fill="#FFF6EC" />
      <path d="M44.5 50C56 45 63 35 65 19H81C79 34 73 43 64 49.5C73 56 80 65 82 79H64C61 65 55 55 44.5 50Z" fill="#C98A55" />
    </svg>
  );
}
