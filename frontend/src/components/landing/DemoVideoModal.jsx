"use client";

// ============================================================
// DemoVideoModal, modal pemutar video demo kasir (dipakai Hero)
//
// Video hanya dimuat saat modal dibuka, jadi tidak membebani load awal.
// Bisa ditutup dengan tombol X, klik area gelap, atau tombol Escape.
// ============================================================

import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";

/**
 * DemoVideoModal
 * Props: open (boolean), onClose (function)
 */
export default function DemoVideoModal({ open, onClose }) {
  // Tutup dengan tombol Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-lp-night/90"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label="Video demo kasir"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.97 }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-4xl overflow-hidden bg-lp-forest text-lp-cream"
          >
            <div className="flex items-center justify-between py-1.5 pl-4 pr-1.5">
              <span className="font-lp text-lg font-bold">Video demo kasir</span>
              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup video"
                autoFocus
                className="flex h-11 w-11 items-center justify-center rounded-[10px] transition-colors hover:text-lp-sun"
              >
                <X size={22} aria-hidden="true" />
              </button>
            </div>

            <div className="relative aspect-video w-full bg-black">
              <video
                src="/landing/sikasirai-3d.mp4"
                // Modal dibuka lewat klik user, jadi autoPlay diizinkan browser.
                // Poster tampil selama video dimuat.
                poster="/landing/sikasirai-3d-poster.jpg"
                preload="metadata"
                autoPlay
                controls
                playsInline
                className="w-full h-full object-contain"
              />
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
