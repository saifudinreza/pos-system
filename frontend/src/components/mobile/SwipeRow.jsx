"use client";

// SwipeRow, baris yang bisa digeser ke kiri untuk dihapus (keranjang).
// Tombol hapus biasa tetap harus tersedia di dalam baris untuk mouse & keyboard.

import { motion } from "framer-motion";
import { Trash2 } from "lucide-react";

export default function SwipeRow({ onDelete, children }) {
  return (
    <motion.li
      layout="position"
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.18 }}
      className="relative overflow-hidden border-b border-brand-black/60 last:border-0"
    >
      <div className="absolute inset-0 bg-danger flex items-center justify-end gap-2 pr-5 text-sm font-semibold" aria-hidden="true">
        <Trash2 size={18} /> Hapus
      </div>
      <motion.div
        drag="x"
        dragDirectionLock
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={{ left: 0.9, right: 0 }}
        onDragEnd={(_, info) => { if (info.offset.x < -110 || info.velocity.x < -700) onDelete(); }}
        className="relative bg-white"
      >
        {children}
      </motion.div>
    </motion.li>
  );
}
