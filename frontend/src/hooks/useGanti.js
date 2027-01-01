"use client";

// ============================================================
// useGanti, penanda ?ganti=1 di halaman login/daftar/lupa password
//
// Artinya: tab ini harus login lagi walau cookie mungkin masih ada (dipakai
// akun lain). Dibawa terus antar halaman supaya middleware tidak memantulkan.
// ============================================================

import { useEffect, useState } from "react";

export default function useGanti() {
  const [ganti, setGanti] = useState(false);
  useEffect(() => { setGanti(new URLSearchParams(window.location.search).has("ganti")); }, []);
  return { ganti, withGanti: (href) => (ganti ? `${href}?ganti=1` : href) };
}
