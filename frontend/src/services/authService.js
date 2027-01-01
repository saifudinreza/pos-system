// ============================================================
// authService.js, Layanan HTTP untuk autentikasi
//
// Analogi: Ini seperti "petugas front desk",
// dia yang ngurusin semua administrasi masuk/keluar:
// daftar akun baru, login, logout, dan cek siapa yang sedang masuk.
//
// PENTING (detail di lib/session.js):
//   - Token: cookie HttpOnly, dibuat /api/session. Tidak disimpan JavaScript.
//   - Data user: sessionStorage, atau localStorage bila "Tetap masuk".
//
// Relasi:
//   - authService ← dipanggil oleh authStore.js (login, register, logout, me)
//   - authService → lib/session.js menyimpan sesi
//   - middleware.js membaca cookie untuk route guard dan proxy API
// ============================================================

import api from "@/lib/axios";
import {
  saveSession, endSession, revokeToken, goToLogin, sessionState, migrateLegacySession,
  getStoredUserRaw, setStoredUser,
} from "@/lib/session";

const authService = {

  // --- LOGIN ---
  // Kirim email + password ke server, terima token Sanctum
  //
  // Backend response shape:
  //   { message: "Login berhasil", data: { user: {...}, token: "..." } }
  //
  // Perhatikan: token ada di data.data.token (bukan data.token!)
  // karena backend membungkus response di dalam { message, data: {...} }
  //
  // remember = true → sesi disimpan permanen di perangkat (dibutuhkan kasir
  // offline: aplikasi bisa dibuka lagi tanpa internet). Tidak dikirim ke server.
  login: async ({ remember = false, ...credentials }) => {
    const { data } = await api.post("/login", credentials);
    // Destructure token dan user dari nested data.data
    const token = data.data?.token;
    const user  = data.data?.user;
    await saveSession(token, user, remember);
    return { token, user, message: data.message };
  },

  // --- REGISTER ---
  // Daftar akun baru, setelah berhasil, langsung login (dapat token)
  // Backend response shape sama dengan login
  register: async (payload) => {
    const { data } = await api.post("/register", payload);
    const token      = data.data?.token;
    const user       = data.data?.user;
    const isNewStore = data.data?.is_new_store ?? true;
    await saveSession(token, user, false);
    return { token, user, is_new_store: isNewStore, message: data.message };
  },

  // --- FORGOT PASSWORD (minta kode OTP 6 digit via email) ---
  // POST /api/forgot-password
  // Server selalu balas pesan yang sama, terdaftar atau tidak (anti user-enumeration)
  forgotPassword: async (email) => {
    const { data } = await api.post("/forgot-password", { email });
    return data;
  },

  // --- RESET PASSWORD (ganti password pakai kode OTP dari email) ---
  // POST /api/reset-password
  resetPassword: async ({ email, otp, password, password_confirmation }) => {
    const { data } = await api.post("/reset-password", { email, otp, password, password_confirmation });
    return data;
  },

  // --- LOGOUT ---
  // Batalkan token di server (Sanctum hapus token dari DB), lalu hapus sesi.
  // Pencabutan tidak ditunggu (server bisa sedang bangun). Offline tetap
  // keluar: lib/session.js mengulanginya saat online.
  logout: async () => {
    // Akun di perangkat sudah diganti lewat tab lain: keluarkan tab ini saja
    if (sessionState() === "other") {
      goToLogin();
      return new Promise(() => {}); // halaman sedang berpindah
    }
    await migrateLegacySession();
    revokeToken();
    await endSession();
  },

  // --- ME (ambil data user dari server) ---
  // Digunakan untuk verifikasi token masih valid dan ambil data terbaru
  // Dipanggil saat aplikasi pertama dibuka (oleh authStore.fetchCurrentUser)
  //
  // Backend response: { data: { id, name, email, role, subscription_plan, ... } }
  me: async () => {
    const { data } = await api.get("/me");
    // Fallback ke data langsung kalau tidak ada wrapper
    const user = data.data ?? data;
    // Update cache user di penyimpanan sesi yang aktif
    if (typeof window !== "undefined") setStoredUser(user);
    return user;
  },

  // --- AMBIL USER DARI SESSIONSTORAGE (synchronous, tidak perlu await) ---
  // Digunakan untuk hydrate state saat pertama kali komponen load
  // Lebih cepat dari request ke server, tampilkan data lama dulu, update nanti
  getStoredUser: () => {
    if (typeof window === "undefined") return null;  // Guard untuk SSR
    try {
      const raw = getStoredUserRaw();
      return raw ? JSON.parse(raw) : null;
    } catch {
      // Kalau JSON corrupt, anggap tidak ada
      return null;
    }
  },

  // --- CEK APAKAH SUDAH LOGIN (synchronous) ---
  // Data user tersimpan = login; tokennya sendiri tidak bisa dibaca JavaScript
  hasSession: () => !!getStoredUserRaw(),
};

export default authService;
