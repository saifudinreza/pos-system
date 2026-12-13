/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    // Izinkan Next.js <Image> memuat gambar dari backend Laravel
    // Backend menyimpan gambar di: http://localhost:8000/storage/products/
    remotePatterns: [
      {
        protocol: "http",
        hostname: "localhost",
        port: "8000",
        pathname: "/storage/**",
      },
      {
        protocol: "http",
        hostname: "127.0.0.1",
        port: "8000",
        pathname: "/storage/**",
      },
      {
        protocol: "https",
        hostname: "*.r2.dev",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "*.cloudflarestorage.com",
        pathname: "/**",
      },
    ],
  },

  // Compress respons HTML/CSS/JS → loading lebih cepat
  compress: true,

  // Matikan x-powered-by header (keamanan + sedikit lebih cepat)
  poweredByHeader: false,

  // Service worker kasir offline (public/sw.js): browser harus selalu cek versi
  // terbaru, jangan disajikan dari cache HTTP.
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
    ];
  },

  // Alias lama kasirai.vercel.app → domain utama, supaya Google tidak
  // mengindeks dua situs (hasil "KasirAI - Vercel" di pencarian). Hanya host
  // persis ini; URL preview Vercel lain tidak ikut di-redirect.
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "kasirai.vercel.app" }],
        destination: "https://sikasirai.com/:path*",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
