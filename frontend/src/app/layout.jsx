// ============================================================
// layout.jsx, Root layout seluruh aplikasi SiKasirAI
//
// Menyusun kerangka HTML dasar: metadata SEO, font preconnect,
// structured data (JSON-LD), Google Analytics (GA4), dan
// Vercel Speed Insights.
//
// Catatan:
//   - GA hanya aktif kalau env NEXT_PUBLIC_GA_MEASUREMENT_ID diisi
//     (component @next/third-parties di-render kondisional)
//   - metadataBase & canonical memakai NEXT_PUBLIC_APP_URL
//     (fallback https://sikasirai.com), env yang sama dipakai
//     sitemap/robots/OG image
//   - og:image diambil otomatis dari app/opengraph-image.png (Next.js file convention)
// ============================================================

import "./globals.css";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { GoogleAnalytics } from "@next/third-parties/google";
import ServiceWorkerRegister from "@/components/pwa/ServiceWorkerRegister";
import ServerLimitNotice from "@/components/layout/ServerLimitNotice";

// ID properti GA4 dari env, di-bake saat build, perlu redeploy kalau diubah
const GA_MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;

// URL publik aplikasi, dipakai untuk metadataBase, canonical, dan JSON-LD
const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://sikasirai.com";

// viewport-fit=cover: konten boleh sampai ke tepi layar HP berponi;
// bar atas & bawah memakai env(safe-area-inset-*).
export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#F5ECE2",
};

export const metadata = {
  metadataBase: new URL(APP_URL),
  title: {
    default: "SiKasirAI, Kasir yang Ngerti Bisnis Kamu",
    template: "%s | SiKasirAI",
  },
  description:
    "Kasir POS + AI Assistant yang jawab pertanyaan bisnismu, \"produk apa paling laku?\" langsung dijawab AI. Kelola stok, transaksi, pajak otomatis, & laporan PDF/Excel. QRIS, kartu, transfer. Mulai gratis, tanpa kartu kredit.",
  keywords: [
    "pos system", "kasir online", "software kasir", "manajemen stok",
    "laporan penjualan", "AI assistant", "kasir pintar", "point of sale",
    "toko online", "manajemen toko", "SiKasirAI", "KasirAI",
  ],
  authors: [{ name: "SiKasirAI Team" }],
  creator: "SiKasirAI",
  publisher: "SiKasirAI",
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  openGraph: {
    type: "website",
    locale: "id_ID",
    url: APP_URL,
    siteName: "SiKasirAI",
    title: "SiKasirAI, Kasir yang Ngerti Bisnis Kamu",
    description:
      "Tanya \"produk apa paling laku bulan ini?\", AI Assistant SiKasirAI langsung jawab. Kelola stok, transaksi, pajak otomatis, & laporan PDF/Excel dalam satu platform. Mulai gratis.",
    // ↑ Gambar og:image diambil otomatis dari app/opengraph-image.png (Next.js file convention), tidak perlu didaftarkan manual di sini
  },
  twitter: {
    card: "summary_large_image",
    title: "SiKasirAI, Kasir yang Ngerti Bisnis Kamu",
    description: "AI Assistant jawab \"produk apa paling laku?\" dalam hitungan detik. Kelola stok, kasir, laporan otomatis. Mulai gratis!",
    creator: "@kasiraai",
  },
  alternates: {
    canonical: APP_URL,
  },
  verification: {
    google: process.env.NEXT_PUBLIC_GOOGLE_VERIFICATION ?? "",
  },
};

export default function RootLayout({ children }) {
  // Structured data JSON-LD (Schema.org), membantu Google memahami
  // bahwa ini aplikasi SaaS, ditampilkan sebagai rich result
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "SiKasirAI",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    description:
      "Platform POS (Point of Sale) berbasis AI untuk manajemen kasir, stok, dan laporan bisnis.",
    url: APP_URL,
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "IDR",
      description: "Paket Free gratis selamanya, tidak perlu kartu kredit",
    },
  };

  return (
    <html lang="id" className="scroll-smooth" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* Buka URL ber-#hash: tandai data-jumped sebelum hydration supaya section tujuan tidak kosong */}
        <script
          dangerouslySetInnerHTML={{
            __html: "if(location.hash)document.documentElement.setAttribute('data-jumped','')",
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      </head>
      <body className="antialiased bg-brand-cream text-brand-black">
        {children}
        {/* Peringatan otomatis saat kuota gratis Render habis */}
        <ServerLimitNotice />
        <SpeedInsights />
        {/* Service worker: halaman /kasir bisa dibuka saat offline (public/sw.js) */}
        <ServiceWorkerRegister />
        {GA_MEASUREMENT_ID && <GoogleAnalytics gaId={GA_MEASUREMENT_ID} />}
      </body>
    </html>
  );
}
