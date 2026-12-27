"use client";

// ============================================================
// ServerLimitNotice, peringatan saat kuota gratis server (Render) habis
//
// Tampil di landing, login, daftar, dan lupa password, supaya pengunjung tahu
// aplikasinya tidak rusak. Status dibaca dari /api/status-server dan dicek ulang
// berkala: begitu server aktif lagi, peringatan hilang sendiri tanpa deploy.
// ============================================================

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ServerOff, X } from "lucide-react";

const PAGES = ["/", "/login", "/register", "/forgot-password"];
const RECHECK_MS = 2 * 60 * 1000;

/** Jatah gratis Render dihitung per bulan kalender, jadi perkiraan aktif = tanggal 1 berikutnya. */
function nextReset() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + 1, 1)
    .toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
}

export default function ServerLimitNotice() {
  const pathname = usePathname();
  const active = PAGES.includes(pathname);
  const [limited, setLimited] = useState(false);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;

    const check = async () => {
      try {
        const res = await fetch("/api/status-server");
        const { status } = await res.json();
        // "unknown" (cold start, timeout) tidak mengubah tampilan
        if (!cancelled && status !== "unknown") setLimited(status === "limit");
      } catch {
        // internet pengunjung putus: biarkan tampilan terakhir
      }
    };
    const onVisible = () => { if (document.visibilityState === "visible") void check(); };

    void check(); // error sudah ditangani di dalam check()
    const timer = setInterval(onVisible, RECHECK_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [active]);

  if (!active || !limited || closed) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-50 mx-auto max-w-xl flex items-start gap-3 rounded-neo-lg bg-brand-black text-white p-4 shadow-lg"
    >
      <ServerOff size={20} className="shrink-0 mt-0.5 text-warning" aria-hidden="true" />
      <div className="min-w-0 flex-1 text-small">
        <p className="font-semibold">Server demo sedang istirahat</p>
        <p className="mt-1 text-white/80">
          Kuota server gratis bulan ini sudah habis, jadi masuk dan daftar belum bisa dipakai.
          Perkiraan aktif lagi {nextReset()}.
          {pathname === "/" && " Sementara itu, cara kerjanya bisa dilihat di video demo."}
        </p>
      </div>
      <button
        type="button"
        onClick={() => setClosed(true)}
        aria-label="Tutup peringatan"
        className="shrink-0 -m-2 w-11 h-11 flex items-center justify-center text-white/70 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-yellow"
      >
        <X size={18} />
      </button>
    </div>
  );
}
