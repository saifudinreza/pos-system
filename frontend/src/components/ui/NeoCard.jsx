// NeoCard, kartu konten (SATU definisi untuk landing & dashboard)
// Analogi: selembar kertas di atas meja: garis tipis, bayangan lembut
// React.memo: kartu dipakai di banyak komponen, memo cegah re-render sia-sia
//
// Sudut: md = rounded-neo-lg (20px), lg = rounded-neo-xl (28px).

import { memo } from "react";

// Varian warna. Key dipakai sebagai prop `variant` (fallback: default)
const VARIANTS = {
  default:   "bg-white text-brand-black",
  highlight: "bg-brand-yellow text-brand-black",
  dark:      "bg-brand-black text-white",
};

// Ukuran: md = kartu dashboard, lg = kartu landing
const BORDER = { md: "border-2 rounded-neo-lg shadow-lift", lg: "border-3 rounded-neo-xl shadow-lift" };

/**
 * NeoCard, kartu konten.
 *
 * Props:
 *   children : isi kartu
 *   variant  : default|highlight|dark (default: default)
 *   size     : md|lg (default: md)
 *   className: class Tailwind tambahan
 *   style    : style inline tambahan (digabung SETELAH shadow bawaan,
 *              jadi bisa di-override sesuai kebutuhan warna kartu)
 *   onClick  : kalau diberikan, kartu jadi bisa diklik,
 *              muncul cursor-pointer + hover "naik" sedikit
 *   noPad    : true → tanpa padding bawaan (p-5), untuk isi yang
 *              butuh kontrol padding sendiri
 */
const NeoCard = memo(function NeoCard({
  children, variant = "default", size = "md", className = "", style = {}, onClick, noPad = false,
}) {
  const sz = BORDER[size] ? size : "md";
  return (
    <div
      onClick={onClick}
      className={[
        "border-brand-black",
        VARIANTS[variant] ?? VARIANTS.default,
        BORDER[sz],
        noPad ? "" : (sz === "lg" ? "p-6" : "p-5"),
        onClick ? "cursor-pointer hover:-translate-x-0.5 hover:-translate-y-0.5 transition-transform" : "",
        className,
      ].filter(Boolean).join(" ")}
      style={style}
    >
      {children}
    </div>
  );
});

export default NeoCard;
