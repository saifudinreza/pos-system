// NeoButton, tombol pil (SATU definisi untuk landing & dashboard)
// Analogi: satu bentuk tombol untuk semua halaman, mengecil sedikit saat ditekan
// React.memo: cegah re-render kalau props tidak berubah (dipakai di banyak tempat sekaligus)
//
// Aturan pakai (lihat frontend/DESIGN_SYSTEM.md):
//   - SATU tombol utama per layar: `cta` (latar terang) atau `inverse` (latar gelap)
//   - Aksi pendukung: `secondary`; aksi pasif/ringan: `ghost`
//   - `primary` (espresso) untuk aksi utama di dalam aplikasi (kasir, form, tabel)
//   - `danger` hanya untuk aksi merusak (hapus, batalkan)
// Untuk tautan (<Link>) pakai neoButtonClass() supaya tampilannya identik.

import { memo } from "react";

// Varian visual (warna). Key dipakai sebagai prop `variant` (fallback: primary)
const VARIANTS = {
  primary:      "bg-brand-black text-white border-transparent hover:bg-brand-black/85",
  secondary:    "bg-white text-brand-black border-brand-black hover:bg-brand-sand",
  dark:         "bg-brand-black text-white border-transparent hover:bg-brand-black/85",
  cta:          "bg-brand-black text-white border-transparent hover:bg-brand-black/85",
  inverse:      "bg-brand-yellow text-brand-black border-transparent hover:bg-brand-yellow/90",
  outlineLight: "bg-transparent text-white border-white/60 hover:border-white hover:bg-white/10",
  danger:       "bg-danger/10 text-danger border-transparent hover:bg-danger/20",
  ghost:        "bg-transparent text-brand-black border-transparent hover:bg-brand-sand",
};

// Ukuran tombol, key dipakai sebagai prop `size` (fallback: md)
const SIZES = {
  sm: "px-3.5 py-1.5 text-[13px] min-h-[36px]",
  md: "px-5 py-2 text-sm min-h-[44px]",
  lg: "px-6 py-3 text-base",
  xl: "px-7 py-4 text-lg",
};

/**
 * neoButtonClass, susun class tombol (dipakai NeoButton dan <Link> bergaya tombol).
 * @param {{variant?:string,size?:string,disabled?:boolean,className?:string}} opts
 */
export function neoButtonClass({ variant = "primary", size = "md", disabled = false, className = "" } = {}) {
  const v = VARIANTS[variant] ? variant : "primary";
  const s = SIZES[size] ? size : "md";
  return [
    "inline-flex items-center justify-center gap-2 font-semibold border-2 rounded-full select-none",
    "transition-all duration-100",
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-yellow",
    VARIANTS[v],
    SIZES[s],
    disabled
      ? "opacity-50 cursor-not-allowed"
      : "cursor-pointer active:scale-[0.97]",
    className,
  ].filter(Boolean).join(" ");
}

/**
 * NeoButton, tombol pil.
 *
 * Props:
 *   children : isi tombol (teks/ikon)
 *   variant  : primary|secondary|dark|cta|inverse|outlineLight|danger|ghost (default: primary)
 *   size     : sm|md|lg|xl (default: md)
 *   loading  : true → tampil spinner, tombol dinonaktifkan, aria-busy
 *   className: class Tailwind tambahan
 *   disabled : true → transparan 50%, cursor-not-allowed, tanpa shadow
 *   type     : atribut `type` (default: "button", aman di dalam form)
 *   onClick  : handler klik
 *   ...props : diteruskan ke <button> (mis. aria-label, title)
 */
const NeoButton = memo(function NeoButton({
  children, variant = "primary", size = "md",
  className = "", disabled = false, loading = false, type = "button",
  onClick, ...props
}) {
  const off = disabled || loading;
  return (
    <button
      type={type} onClick={onClick} disabled={off}
      aria-busy={loading || undefined}
      className={neoButtonClass({ variant, size, disabled: off, className })}
      {...props}
    >
      {loading && (
        <span
          aria-hidden="true"
          className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin"
        />
      )}
      {children}
    </button>
  );
});

export default NeoButton;
