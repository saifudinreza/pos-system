// ============================================================
// axios.js, Konfigurasi HTTP Client utama
//
// Analogi: Ini seperti "kurir resmi" antara frontend dan backend.
// Setiap kali frontend mau minta/kirim data ke server Laravel,
// semua permintaan itu dikirim lewat kurir ini.
//
// Keuntungan pakai satu axios instance:
// - Request yang butuh login lewat /api/backend (domain sendiri); middleware.js
//   yang mengisi Authorization dari cookie HttpOnly
// - Jika token expired (401), otomatis redirect ke login
// - Base URL cukup ditulis satu kali di sini
// ============================================================

import axios from "axios";
import { endSession, dropTabSession, sessionState, migrateLegacySession } from "@/lib/session";

const API_URL = process.env.NEXT_PUBLIC_API_URL; // → http://localhost:8000/api

// Endpoint tanpa login, langsung ke backend supaya batas percobaan per IP
// tetap menghitung IP pengguna, bukan IP server Vercel.
const DIRECT = ["/login", "/register", "/forgot-password", "/reset-password", "/check-tenant"];
const isDirect = (config) => DIRECT.includes(config?.url?.split("?")[0]);

// Buat satu "kurir" dengan konfigurasi dasar
const api = axios.create({
  baseURL: "/api/backend", // diteruskan middleware.js ke NEXT_PUBLIC_API_URL
  // TIDAK set Content-Type global di sini, karena:
  // - JSON request: axios otomatis set application/json
  // - File upload (FormData): browser harus set multipart/form-data + boundary sendiri
  // Jika kita paksa application/json, upload gambar produk akan gagal
});

// Jumlah request yang sedang berjalan, dipakai "tarik untuk segarkan" supaya
// ikonnya berhenti tepat saat data baru selesai dimuat.
let inflight = 0;
const settle = () => { inflight = Math.max(0, inflight - 1); };

/** waitForIdle, selesai saat tidak ada request berjalan (paling lama `max` ms). */
export async function waitForIdle(max = 8000) {
  const until = Date.now() + max;
  await new Promise((r) => setTimeout(r, 150)); // beri waktu halaman memulai request
  while (inflight > 0 && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
}

// ============================================================
// INTERCEPTOR REQUEST, "Pemeriksaan sebelum surat dikirim"
// ============================================================
api.interceptors.request.use(
  async (config) => {
    inflight++;
    if (isDirect(config)) {
      config.baseURL = API_URL;
      return config;
    }
    if (typeof window !== "undefined") {
      config.headers["X-Requested-With"] = "XMLHttpRequest"; // anti-CSRF
      await migrateLegacySession();
      // Tanpa data user di perangkat = belum login, walau cookie masih ada
      const state = sessionState();
      if (state !== "ok") {
        const error = new axios.AxiosError("Sesi berakhir. Silakan masuk lagi.", "ERR_SESSION", config);
        error.response = { status: 401, data: { message: error.message }, headers: {}, config };
        error.otherAccount = state === "other";
        throw error;
      }
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Keluar sekali saja walau banyak request gagal bersamaan. Cookie harus sudah
// terhapus sebelum pindah, kalau tidak middleware melempar balik ke /dashboard.
let leaving = null;
function leave(error) {
  if (leaving) return;
  if (error.otherAccount) {
    // Cookie milik akun lain yang masih dipakai: jangan dihapus
    dropTabSession();
    leaving = Promise.resolve();
    window.location.href = "/login?ganti=1";
    return;
  }
  // ERR_SESSION: tab ini memang belum login, sesi tab lain tidak perlu dicabut
  leaving = endSession({ retry: error.code !== "ERR_SESSION" })
    .finally(() => { window.location.href = "/login"; });
}

// 5xx tanpa pesan JSON dari Laravel (proxy gagal) = server tidak terjangkau
const isGatewayError = (response) =>
  [500, 502, 503, 504].includes(response?.status) && typeof response.data?.message !== "string";

// ============================================================
// INTERCEPTOR RESPONSE, "Pemeriksaan saat surat balasan datang"
// Analogi: seperti resepsionis yang sortir surat, surat normal
// langsung diteruskan, surat masalah (error) ditangani lebih dulu
// ============================================================
api.interceptors.response.use(
  // Respons sukses (2xx): paksa semua URL gambar ke HTTPS
  // Ini fix Mixed Content error, backend Render generate http:// tapi Vercel pakai https://
  (response) => {
    settle();
    // LEWATI respons biner (download PDF/Excel, responseType: "blob"),
    // Blob tidak bisa di-stringify (hasilnya "{}") dan akan merusak file unduhan.
    if (response.config?.responseType === "blob") return response;

    if (response.data && typeof response.data === "object") {
      // (localhost dikecualikan: backend lokal tidak punya HTTPS, gambar jadi rusak)
      const fixed = JSON.stringify(response.data).replace(/http:\/\/(?!localhost|127\.0\.0\.1)/g, "https://");
      // Lewat proxy, Laravel bisa menyusun URL gambar dengan domain frontend.
      // Gambar tetap diambil dari /api/media milik backend.
      const media = typeof window === "undefined" ? fixed : fixed.replace(
        new RegExp(`https?://${window.location.host.replaceAll(".", "\\.")}/api/media/`, "g"),
        `${new URL(API_URL).origin}/api/media/`
      );
      response.data = JSON.parse(media);
    }
    return response;
  },

  // Respons error: periksa jenis errornya
  (error) => {
    settle();
    // Samakan dengan "jaringan putus" (tanpa response) supaya kasir offline,
    // antrian sinkron, dan pesan error berlaku seperti biasa
    if (isGatewayError(error.response)) {
      error.response = undefined;
      error.code = "ERR_NETWORK";
    }
    if (typeof window !== "undefined") {
      // 401 = sesi tidak valid atau sudah expired. Dari /login = sandi salah.
      if (error.response?.status === 401 && !isDirect(error.config)) leave(error);

      if (error.response?.status === 403) {
        // 403 = Forbidden: token valid tapi tidak punya izin (role tidak cukup)
        // Analogi: punya kunci rumah tapi tidak boleh masuk ruang tertentu
        console.warn("[API] 403 Forbidden, akses ditolak untuk resource ini");
      }
    }
    return Promise.reject(error);
  }
);

export default api;
