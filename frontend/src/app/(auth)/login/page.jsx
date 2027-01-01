"use client";

// ============================================================
// Login Page, Halaman masuk ke sistem
// Analogi: Ini seperti "pintu masuk kantor", setiap karyawan
// harus scan ID (email+password) sebelum boleh masuk ke ruang kerja.
//
// Alur:
//   1. User isi form → klik Masuk
//   2. authStore.login() → kirim ke POST /api/login
//   3. Server validasi → kirim token Sanctum
//   4. Token simpan di localStorage → redirect ke /dashboard
//
// Enhancement: Turtle pet loading overlay saat Render backend cold-starting.
// Overlay menampilkan animasi kura-kura berjalan + tips berganti +
// progress bar animatif supaya user sabar menunggu server bangun.
// Overlay hanya muncul kalau /up belum menjawab setelah 800 ms; kalau
// server tidak terjangkau, form tetap bisa dipakai dengan pesan error.
// ============================================================

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import useAuthStore from "@/stores/authStore";
import useGanti from "@/hooks/useGanti";
import { getErrorMessage } from "@/lib/utils";
import { warmUpBackend } from "@/lib/warmup";
import LogoMark from "@/components/brand/LogoMark";
import {
  CheckCircle2,
  Eye,
  EyeOff,
} from "lucide-react";

// Status text yang bertahap selama inisialisasi server
const LOADING_PHASES = [
  "Menghubungkan ke cloud server...",
  "Memverifikasi database & enkripsi sesi...",
  "Menyiapkan modul kasir & inventori...",
  "Sistem siap, membuka ruang masuk...",
];

// Konfigurasi partikel melayang
const PARTICLES = [
  { left: "10%", bottom: "-20px", w: 14, h: 14, bg: "#B87845", delay: 0, dur: 4 },
  { left: "25%", bottom: "-30px", w: 10, h: 10, bg: "#55703A", delay: 0.8, dur: 3.5 },
  { left: "42%", bottom: "-15px", w: 18, h: 18, bg: "#D3B99E", delay: 1.6, dur: 5 },
  { left: "60%", bottom: "-25px", w: 12, h: 12, bg: "#8C5429", delay: 0.4, dur: 4.2 },
  { left: "75%", bottom: "-10px", w: 16, h: 16, bg: "#E0A048", delay: 2.0, dur: 3.8 },
  { left: "88%", bottom: "-35px", w: 11, h: 11, bg: "#B87845", delay: 1.2, dur: 4.5 },
  { left: "5%",  bottom: "-40px", w: 8,  h: 8,  bg: "#A53C24", delay: 2.4, dur: 3.2 },
  { left: "50%", bottom: "-18px", w: 13, h: 13, bg: "#55703A", delay: 0.6, dur: 4.8 },
];

// ======================================================
// LoadingOverlay, Full-screen 3D loading saat cold-start
// ======================================================
function LoadingOverlay({ visible, onExitComplete }) {
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [exiting, setExiting] = useState(false);

  // Fase status bertahap: ganti tiap 2.6 detik
  useEffect(() => {
    if (!visible && !exiting) return;
    const t = setInterval(() => {
      setPhaseIdx((i) => Math.min(i + 1, LOADING_PHASES.length - 1));
    }, 2600);
    return () => clearInterval(t);
  }, [visible, exiting]);

  // Saat server warm (visible → false), trigger exit animation
  useEffect(() => {
    if (!visible && !exiting) {
      setExiting(true);
      const t = setTimeout(() => {
        setExiting(false);
        onExitComplete?.();
      }, 700);
      return () => clearTimeout(t);
    }
  }, [visible, exiting, onExitComplete]);

  if (!visible && !exiting) return null;

  return (
    <div
      className={exiting ? "loading-overlay-exit" : ""}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 50,
        background: "var(--cream)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "28px",
        overflow: "hidden",
      }}
    >
      {/* Background grid pattern */}
      <div className="bg-grid" aria-hidden="true" />

      {/* Floating particles */}
      {PARTICLES.map((p, i) => (
        <div
          key={i}
          className="loading-particle"
          style={{
            left: p.left,
            bottom: p.bottom,
            width: p.w,
            height: p.h,
            background: p.bg,
            animationDuration: `${p.dur}s`,
            animationDelay: `${p.delay}s`,
          }}
        />
      ))}

      {/* Brand Header */}
      <motion.div
        initial={{ opacity: 0, y: -16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        style={{
          display: "flex",
          alignItems: "center",
          gap: "12px",
          position: "relative",
          zIndex: 2,
        }}
      >
        <LogoMark size={38} />
        <span
          style={{
            fontFamily: "'Space Grotesk', sans-serif",
            fontWeight: 800,
            fontSize: "26px",
            letterSpacing: "-0.5px",
          }}
        >
          SiKasirAI
        </span>
      </motion.div>

      {/* 3D Isometric Server & Database Core */}
      <motion.div
        initial={{ opacity: 0, scale: 0.7 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ type: "spring", stiffness: 220, damping: 18, delay: 0.2 }}
        style={{
          position: "relative",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          zIndex: 2,
        }}
      >
        {/* Turtle Pet Loading */}
        <div className="turtle-pet-container">
          {/* Speech bubble */}
          <motion.div
            animate={{ y: [0, -4, 0] }}
            transition={{ duration: 1.5, repeat: Infinity, ease: "easeInOut" }}
            className="turtle-speech-bubble"
          >
            <span className="turtle-speech-text">Loading...</span>
            <span className="turtle-speech-dots">
              <span className="turtle-dot" style={{ animationDelay: "0s" }} />
              <span className="turtle-dot" style={{ animationDelay: "0.2s" }} />
              <span className="turtle-dot" style={{ animationDelay: "0.4s" }} />
            </span>
          </motion.div>

          {/* Video frame with neobrutalist border */}
          <div className="turtle-video-frame">
            <video
              src="/landing/Pond turtle walking.mp4"
              autoPlay
              loop
              muted
              playsInline
              className="turtle-video"
            />
            {/* Watermark cover overlay */}
            <div className="turtle-watermark-cover" />
          </div>

          {/* Walking indicator dots */}
          <div className="turtle-walk-dots">
            <span className="walk-dot" style={{ animationDelay: "0s" }} />
            <span className="walk-dot" style={{ animationDelay: "0.3s" }} />
            <span className="walk-dot" style={{ animationDelay: "0.6s" }} />
          </div>
        </div>
      </motion.div>

      {/* Status Phase & Progress */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.4 }}
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: "14px",
          position: "relative",
          zIndex: 2,
        }}
      >
        {/* Phase Text */}
        <AnimatePresence mode="wait">
          <motion.p
            key={phaseIdx}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            style={{
              fontFamily: "'Space Grotesk', sans-serif",
              fontWeight: 800,
              fontSize: "17px",
              color: "var(--ink)",
              textAlign: "center",
            }}
          >
            {LOADING_PHASES[phaseIdx]}
          </motion.p>
        </AnimatePresence>

        {/* Progress bar */}
        <div className="loading-progress-track" style={{ boxShadow: "3px 3px 0 var(--shadow)" }}>
          <div className="loading-progress-bar" />
        </div>

        {/* Subtext (Natural, Professional, No Slop) */}
        <p
          style={{
            fontFamily: "'JetBrains Mono', monospace",
            fontSize: "10.5px",
            fontWeight: 600,
            color: "#666",
            textAlign: "center",
            lineHeight: 1.5,
            maxWidth: "380px",
          }}
        >
          Sedang menginisialisasi cloud server (sekitar ~15–25 detik saat pertama kali diakses).
          <br />
          Terima kasih telah menunggu dengan sabar.
        </p>
      </motion.div>
    </div>
  );
}

// ======================================================
// LoginPage, Halaman login utama
// ======================================================
export default function LoginPage() {
  // ── State ──
  // form: nilai input email & password · error: pesan gagal login
  // serverWarm: indikator backend sudah siap dijawab (anti cold start Render)
  const { login, isLoading } = useAuthStore();

  const { ganti, withGanti } = useGanti();
  const [form, setForm]         = useState({ email: "", password: "" });
  const [error, setError]       = useState("");
  const [serverWarm, setServerWarm] = useState(false);
  const [serverOk, setServerOk] = useState(false); // server benar-benar menjawab, bukan gagal/timeout
  const [showOverlay, setShowOverlay] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  // Tetap masuk di perangkat ini: sesi disimpan permanen (lib/session.js),
  // dibutuhkan kasir offline supaya aplikasi bisa dibuka lagi tanpa internet.
  const [remember, setRemember] = useState(false);

  // ── Efek saat halaman terbuka ──
  // Bangunkan backend Render lewat /up. Overlay kura-kura baru muncul kalau
  // server belum menjawab setelah 800 ms, jadi saat server sudah bangun
  // user langsung melihat form tanpa kedipan overlay.
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!cancelled) setShowOverlay(true);
    }, 800);

    warmUpBackend().then(({ ok }) => {
      if (cancelled) return;
      clearTimeout(timer);
      setServerWarm(true);
      setServerOk(ok);
      // Form tetap bisa dipakai walau server tidak terjangkau
      if (!ok) {
        setError("Server sedang tidak bisa dihubungi. Coba muat ulang halaman dalam beberapa saat.");
      }
    });

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  // Callback saat overlay selesai exit animation
  const handleOverlayExit = useCallback(() => {
    setShowOverlay(false);
  }, []);

  /**
   * handleChange, Update nilai input form sesuai field yang diketik.
   * Error lama di-reset supaya pesan merah hilang begitu user mengetik ulang.
   */
  const handleChange = (e) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
    setError("");
  };

  /**
   * handleSubmit, Kirim kredensial ke authStore.login().
   * Berhasil → redirect ke /dashboard (full reload via window.location
   * supaya middleware auth Next.js ikut re-evaluasi token baru).
   */
  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    try {
      await login({ ...form, remember });
      window.location.href = "/dashboard";
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  // ── Render: overlay loading + logo + kartu form + link bantuan ──
  return (
    <>
      {/* 3D Loading overlay saat server belum warm */}
      {showOverlay && (
        <LoadingOverlay
          visible={!serverWarm}
          onExitComplete={handleOverlayExit}
        />
      )}

      <div className="min-h-screen bg-brand-cream flex items-center justify-center px-4">
        {/* ── Kartu login ── */}
        <motion.div
          className="w-full max-w-md"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: showOverlay && !serverWarm ? 0.3 : 1, y: showOverlay && !serverWarm ? 20 : 0 }}
          transition={{ duration: 0.5, ease: [0.22, 0.61, 0.36, 1] }}
        >

          {/* Logo */}
          <div className="flex items-center gap-3 justify-center mb-8">
            <LogoMark size={48} />
            <span className="font-serif text-4xl">SiKasirAI</span>
          </div>

          {/* Form box */}
          <div
            className="bg-white border-3 border-brand-black p-8"
            style={{ boxShadow: "6px 6px 0 var(--shadow)" }}
          >
            <h1 className="font-black text-2xl font-grotesk mb-1">Masuk</h1>
            <p className="text-sm text-brand-black/50 font-medium mb-6">
              Masukkan akun kamu untuk melanjutkan
            </p>

            {ganti && !error && (
              <div role="status" className="mb-4 px-4 py-3 bg-brand-sand border-2 border-brand-black text-sm font-semibold">
                Sesi di tab ini berakhir atau akun lain sudah masuk di perangkat ini. Silakan masuk lagi.
              </div>
            )}

            {/* Error global */}
            {error && (
              <div className="mb-4 px-4 py-3 bg-red-50 border-2 border-red-400 text-red-700 text-sm font-semibold">
                {error}
              </div>
            )}

            <form method="post" onSubmit={handleSubmit} className="space-y-4">
              {/* Email */}
              <div className="flex flex-col gap-1.5">
                <label htmlFor="login-email" className="text-sm font-bold">Email <span className="text-red-500">*</span></label>
                <input
                  id="login-email" name="email" type="email" required
                  value={form.email} onChange={handleChange}
                  placeholder="nama@email.com"
                  className="w-full px-3 py-2.5 text-sm border-2 border-brand-black outline-none focus:border-brand-yellow"
                  style={{ boxShadow: "2px 2px 0 var(--shadow)" }}
                />
              </div>

              {/* Password */}
              <div className="flex flex-col gap-1.5">
                <label htmlFor="login-password" className="text-sm font-bold">Password <span className="text-red-500">*</span></label>
                <div className="relative">
                  <input
                    id="login-password" name="password" type={showPassword ? "text" : "password"} required
                    autoComplete="current-password"
                    autoCapitalize="none" autoCorrect="off" spellCheck={false}
                    value={form.password} onChange={handleChange}
                    placeholder="Masukkan password"
                    className="w-full px-3 pr-10 py-2.5 text-sm border-2 border-brand-black outline-none focus:border-brand-yellow [&::-ms-reveal]:hidden"
                    style={{ boxShadow: "2px 2px 0 var(--shadow)" }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    onMouseDown={(e) => e.preventDefault()} // fokus tetap di input, keyboard HP tidak tertutup
                    aria-label="Tampilkan password"
                    aria-pressed={showPassword}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-brand-black/60 hover:text-brand-black"
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              {/* Tetap masuk + lupa password */}
              <div className="flex items-start justify-between gap-3 -mt-1">
                <label className="flex items-start gap-2 text-xs font-semibold text-brand-black/70 cursor-pointer select-none">
                  <input
                    type="checkbox" name="remember"
                    checked={remember} onChange={(e) => setRemember(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-[rgb(var(--yellow-rgb))] shrink-0"
                  />
                  <span>
                    Tetap masuk di perangkat ini
                    <span className="block text-[11px] font-medium text-brand-black/50">Untuk kasir offline. Jangan dicentang di perangkat umum.</span>
                  </span>
                </label>
                <Link href={withGanti("/forgot-password")} className="shrink-0 text-xs font-bold text-brand-black/60 hover:text-brand-black underline underline-offset-2 transition-colors">
                  Lupa password?
                </Link>
              </div>

              {/* Status server — shown only if overlay already gone but server still cold */}
              {!serverWarm && !showOverlay && (
                <p className="text-[11px] text-brand-black/40 font-mono flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 bg-amber-400 rounded-full animate-pulse inline-block" />
                  Menghubungkan ke server...
                </p>
              )}

              {/* Server ready indicator */}
              {serverOk && (
                <motion.p
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="text-[11px] text-green-600 font-mono flex items-center gap-1.5 font-semibold"
                >
                  <CheckCircle2 size={12} color="#55703A" />
                  Server cloud siap
                </motion.p>
              )}

              {/* Tombol submit */}
              <button
                type="submit"
                disabled={isLoading}
                className="w-full min-h-[52px] rounded-full bg-brand-black text-white font-semibold text-base disabled:opacity-50 hover:bg-brand-black/85 transition-colors"
                style={{ boxShadow: "3px 3px 0 var(--shadow)" }}
              >
                {isLoading ? "Masuk..." : "Masuk →"}
              </button>
            </form>

            <p className="mt-5 text-sm text-center text-brand-black/60">
              Belum punya akun?{" "}
              <Link href={withGanti("/register")} className="font-black text-brand-black underline underline-offset-2">
                Daftar sekarang
              </Link>
            </p>
          </div>

          {/* Link kembali ke landing */}
          <p className="text-center mt-4">
            <Link href="/" className="text-xs font-semibold text-brand-black/40 hover:text-brand-black transition-colors">
              ← Kembali ke halaman utama
            </Link>
          </p>
        </motion.div>
      </div>
    </>
  );
}
