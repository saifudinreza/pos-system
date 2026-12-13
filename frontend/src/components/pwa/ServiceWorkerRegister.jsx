"use client";

// ============================================================
// ServiceWorkerRegister, daftarkan public/sw.js (kasir offline)
//
// Hanya di production: di `next dev` service worker bikin halaman lama
// tersimpan di cache dan membingungkan saat development.
// Dipasang sekali di app/layout.js.
// ============================================================

import { useEffect } from "react";

export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;

    const register = () => navigator.serviceWorker.register("/sw.js").catch(() => {});
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
  }, []);

  return null;
}
