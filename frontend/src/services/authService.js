// ============================================================
// authService.js, Layanan HTTP untuk autentikasi
//
// Analogi: Ini seperti "petugas front desk",
// dia yang ngurusin semua administrasi masuk/keluar:
// daftar akun baru, login, logout, dan cek siapa yang sedang masuk.
//
// PENTING, Dua tempat penyimpanan token (detail di lib/session.js):
//
//   1. Storage browser → dibaca axios.js (header Authorization: Bearer)
//      - default: sessionStorage, tutup tab/browser = auto logout
//      - "Tetap masuk di perangkat ini" (centang di login): localStorage,
//        supaya kasir offline bisa membuka aplikasi lagi tanpa internet
//
//   2. Cookie "token" → dibaca middleware.js (route guard di server)
//      - default: cookie sesi; "tetap masuk": max-age 30 hari
//
//   Keduanya selalu ditulis/dihapus bersama lewat saveSession()/clearSession().
//
// Relasi:
//   - authService ← dipanggil oleh authStore.js (login, register, logout, me)
//   - authService → axios.js membaca token lewat lib/session.js
//   - authService → middleware.js membaca cookie untuk route guard
// ============================================================

import api from "@/lib/axios";
import { saveSession, clearSession, getToken, getStoredUserRaw, setStoredUser } from "@/lib/session";

// Penyimpanan token (sessionStorage biasa, atau localStorage bila "tetap masuk
// di perangkat ini") + cookie untuk middleware, semuanya di lib/session.js.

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
    saveSession(token, user, remember);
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
    saveSession(token, user, false);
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
  // Batalkan token di server (Sanctum hapus token dari DB),
  // lalu bersihkan dari localStorage dan cookie
  //
  // try/finally: bahkan jika request gagal (misal token sudah expired),
  // kita tetap bersihkan localStorage dan cookie
  logout: async () => {
    try {
      await api.post("/logout");
    } finally {
      clearSession();
    }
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

  // --- CEK APAKAH ADA TOKEN (synchronous) ---
  // Dipakai authStore.isAuthenticated dan fetchCurrentUser
  // untuk skip request ke server kalau token tidak ada
  hasToken: () => {
    if (typeof window === "undefined") return false;
    return !!getToken();
  },
};

export default authService;
