"use client";

// ============================================================
// BottomSheet, satu wadah untuk semua dialog aplikasi
//
//  - HP      : lembar yang naik dari bawah, bisa ditutup dengan menarik
//              pegangan/judulnya ke bawah (swipe to dismiss)
//  - Desktop : dialog biasa di tengah layar
//
// Dirender lewat portal ke <body>, karena elemen induk yang punya transform
// (mis. .page-fade) membuat position: fixed salah acuan.
// ============================================================

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useDragControls, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";
import { useMediaQuery } from "@/hooks/useMediaQuery";

const WIDTH = { sm: "sm:max-w-sm", md: "sm:max-w-lg", lg: "sm:max-w-2xl", xl: "sm:max-w-4xl" };

// Sheet bisa bertumpuk: scroll body baru dilepas saat yang terakhir ditutup,
// dan Escape/Tab hanya ditangani sheet paling atas.
const stack = [];

/**
 * Props:
 *   isOpen, onClose
 *   title     : judul (teks). Tanpa title wajib isi `label` untuk pembaca layar
 *   footer    : baris tombol di bawah, selalu terlihat
 *   size      : sm|md|lg|xl, lebar maksimal di desktop
 *   full      : true → tinggi penuh di HP (keranjang, panel AI)
 *   bare      : true → tanpa header & padding, isi mengatur tampilannya sendiri
 *   below     : lebar layar (px) yang memakai mode sheet, default 640
 *   zIndex    : default 50
 */
export default function BottomSheet({ isOpen, ...props }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>{isOpen && <Sheet key="sheet" {...props} />}</AnimatePresence>,
    document.body
  );
}

function Sheet({
  onClose, title, label, children, footer, size = "md",
  full = false, bare = false, below = 640, zIndex = 50,
}) {
  const isSheet = useMediaQuery(`(max-width: ${below - 1}px)`);
  const reduce = useReducedMotion();
  const drag = useDragControls();
  const panelRef = useRef(null);
  const downOnBackdrop = useRef(false);
  const titleId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const me = {};
    stack.push(me);
    const before = document.activeElement;
    document.body.style.overflow = "hidden";
    const panel = panelRef.current;
    // Hormati autoFocus di dalam isi; kalau tidak ada, fokus ke panelnya
    if (!panel.contains(document.activeElement)) panel.focus({ preventScroll: true });

    const onKey = (e) => {
      if (stack[stack.length - 1] !== me) return;
      if (e.key === "Escape") closeRef.current?.();
      if (e.key !== "Tab") return;
      const list = [...panel.querySelectorAll('a[href],button:not(:disabled),input:not(:disabled),select,textarea,summary,[tabindex="0"]')]
        .filter((el) => el.offsetParent !== null);
      if (!list.length) { e.preventDefault(); return; }
      const first = list[0], last = list[list.length - 1], cur = document.activeElement;
      if (e.shiftKey && (cur === first || cur === panel)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      stack.splice(stack.indexOf(me), 1);
      if (!stack.length) document.body.style.overflow = "";
      before?.focus?.({ preventScroll: true });
    };
  }, []);

  const hidden = reduce ? { opacity: 0 } : isSheet ? { y: "100%" } : { opacity: 0, scale: 0.97 };
  const shown = reduce ? { opacity: 1 } : isSheet ? { y: 0 } : { opacity: 1, scale: 1 };
  const startDrag = (e) => { if (isSheet && !e.target.closest("button,a,input")) drag.start(e); };

  return (
    <motion.div
      className={`fixed inset-0 flex justify-center ${isSheet ? "items-end" : "items-center p-4"}`}
      style={{ zIndex }}
      initial={{ backgroundColor: "rgba(34,20,13,0)" }}
      animate={{ backgroundColor: "rgba(34,20,13,0.55)" }}
      exit={{ backgroundColor: "rgba(34,20,13,0)" }}
      // Tutup hanya kalau tekan DAN lepas di area gelap, supaya menyeleksi teks
      // di form yang tergeser keluar kotak tidak menutup dialog.
      onPointerDown={(e) => { downOnBackdrop.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (downOnBackdrop.current && e.target === e.currentTarget) onClose?.(); }}
    >
      <motion.div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={title ? undefined : label}
        tabIndex={-1}
        initial={hidden}
        animate={shown}
        exit={hidden}
        transition={{ type: "tween", duration: reduce ? 0.01 : 0.28, ease: [0.22, 1, 0.36, 1] }}
        drag={isSheet ? "y" : false}
        dragControls={drag}
        dragListener={false}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0, bottom: 1 }}
        onDragEnd={(_, info) => { if (info.offset.y > 110 || info.velocity.y > 600) onClose?.(); }}
        className={`flex flex-col w-full bg-white text-brand-text outline-none overflow-hidden ${
          isSheet
            ? `rounded-t-[28px] ${full ? "h-[94dvh]" : "max-h-[92dvh]"}`
            : `rounded-neo-xl max-h-[90vh] ${full ? "h-[90vh]" : ""} ${WIDTH[size] ?? WIDTH.md}`
        }`}
      >
        {isSheet && (
          <div onPointerDown={startDrag} className="shrink-0 pt-2.5 pb-1.5 touch-none cursor-grab" aria-hidden="true">
            <div className="mx-auto w-10 h-1.5 rounded-full bg-brand-black/20" />
          </div>
        )}
        {!bare && (
          <div
            onPointerDown={startDrag}
            className={`shrink-0 flex items-center justify-between gap-3 px-5 ${isSheet ? "pb-3 touch-none" : "py-4"}`}
          >
            <h2 id={titleId} className="text-2xl leading-tight">{title}</h2>
            <button
              type="button" onClick={onClose} aria-label="Tutup"
              className="shrink-0 w-11 h-11 -mr-2 rounded-full flex items-center justify-center hover:bg-brand-sand"
            >
              <X size={20} />
            </button>
          </div>
        )}
        {bare ? children : (
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 pb-5 scrollbar-thin">{children}</div>
        )}
        {footer && (
          <div className="shrink-0 border-t border-brand-black px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] bg-white">
            {footer}
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}
