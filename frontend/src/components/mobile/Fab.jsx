"use client";

// Fab, tombol aksi utama yang mengambang di atas navigasi bawah (HP & tablet).
// Di desktop disembunyikan; aksi yang sama harus ada sebagai tombol biasa.

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Plus } from "lucide-react";

export default function Fab({ onClick, label, Icon = Plus }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  // Portal: halaman dibungkus .page-fade/transform yang merusak position: fixed
  return createPortal(
    <button
      type="button"
      onClick={onClick}
      className="lg:hidden fixed right-4 z-30 h-14 pl-4 pr-5 rounded-full bg-brand-yellow font-semibold flex items-center gap-2 shadow-[0_14px_30px_-10px_rgba(34,20,13,0.55)] active:scale-95 transition-transform bottom-[calc(var(--bottom-nav)+env(safe-area-inset-bottom)+16px)]"
    >
      <Icon size={22} aria-hidden="true" />
      {label}
    </button>,
    document.body
  );
}
