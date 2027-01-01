// StatCard, Kartu statistik ringkasan di dashboard
// Analogi: seperti papan skor di lapangan, angka besar yang langsung terlihat

import NeoCard from "@/components/ui/NeoCard";

// Warna latar & teks kartu, key dipakai sebagai prop `color` (fallback: white)
const BG_STYLE = {
  yellow: { backgroundColor: "var(--yellow)",  color: "var(--ink)" },
  black:  { backgroundColor: "var(--ink)",     color: "var(--on-dark)" },
  white:  { backgroundColor: "var(--surface)", color: "var(--text)" },
  green:  { backgroundColor: "rgb(var(--success-rgb) / 0.16)", color: "var(--text)" },
  orange: { backgroundColor: "rgb(var(--warning-rgb) / 0.16)", color: "var(--text)" },
};

/**
 * StatCard, kartu statistik besar di dashboard.
 *
 * Props:
 *   label : judul kecil di atas
 *   value : angka utama (besar)
 *   sub   : teks info tambahan di bawah value
 *   icon  : elemen ikon (opsional, tampil di pojok kanan atas)
 *   color : key dari BG_STYLE, yellow|black|white|green|orange
 *   trend : angka persen (opsional), ≥0 → ▲ hijau, <0 → ▼ merah
 */
export default function StatCard({ label, value, sub, icon, color = "yellow", trend }) {
  const bgStyle = BG_STYLE[color] ?? BG_STYLE.white;

  return (
    <NeoCard className="flex flex-col gap-3 h-full" style={bgStyle}>
      {/* Baris atas: label + ikon */}
      <div className="flex items-center justify-between">
        <p className="text-[13px] leading-tight font-medium opacity-80">{label}</p>
        {icon && <span className="text-2xl leading-none">{icon}</span>}
      </div>

      {/* Angka utama */}
      {/* Ukuran huruf mengikuti lebar kartu supaya nominal tidak pecah baris */}
      <div className="[container-type:inline-size]">
        <p className={`${String(value).length <= 5 ? "text-2xl" : "text-[length:clamp(0.875rem,11cqi,1.5rem)]"} font-bold font-mono leading-tight tracking-tight whitespace-nowrap`}>{value}</p>
      </div>

      {/* Sub-info + tren, tren ditampilkan dengan panah + warna (▲ hijau / ▼ merah) */}
      {(sub || trend) && (
        <div className="flex items-center gap-2">
          {sub && <p className="text-xs font-medium opacity-80">{sub}</p>}
          {trend !== undefined && (
            <span className={`text-xs font-black ${trend >= 0 ? "text-green-600" : "text-red-500"}`}>
              {trend >= 0 ? "▲" : "▼"} {Math.abs(trend)}%
            </span>
          )}
        </div>
      )}
    </NeoCard>
  );
}
