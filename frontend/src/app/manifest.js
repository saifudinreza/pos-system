// ============================================================
// manifest.js, Web App Manifest (PWA) untuk SiKasirAI
//
// Next.js file convention: menghasilkan /manifest.webmanifest
// yang dipakai browser saat user "Add to Home Screen".
// Warna mengikuti brand: latar krem (#F5ECE2) + logo espresso (#22140D).
//
// Dua jenis ikon:
//  - "any"      : ubin logo, sudut transparan
//  - "maskable" : latar espresso penuh, isi di zona aman tengah, supaya
//                 Android bebas memotongnya jadi lingkaran/squircle
// Nama file sengaja diganti (bukan ditimpa) agar Chrome/Android
// mendeteksi ikon baru dan memperbarui ikon PWA yang sudah terpasang.
//
//  Icon di sini (web-app-manifest-*.png) juga harus masuk
// exclusion matcher middleware.js, prefix "web-app-manifest" sudah ada.
// ============================================================

export default function manifest() {
  return {
    id: "/",
    name: "SiKasirAI, Kasir yang Ngerti Bisnis Kamu",
    short_name: "SiKasirAI",
    description:
      "Kasir POS + AI Assistant untuk kelola penjualan, stok, dan laporan bisnis.",
    start_url: "/",
    display: "standalone",
    background_color: "#F5ECE2",
    theme_color: "#F5ECE2",
    icons: [
      { src: "/web-app-manifest-struk-any-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/web-app-manifest-struk-any-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/web-app-manifest-struk-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/web-app-manifest-struk-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
