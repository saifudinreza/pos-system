"use client";

// ============================================================
// PullToRefresh, area scroll yang bisa ditarik ke bawah untuk memuat ulang
//
// Hanya aktif saat posisi scroll paling atas dan gerakannya dominan vertikal.
// Di desktop berperilaku seperti <div> yang bisa di-scroll biasa.
// onRefresh boleh async; ikon berputar sampai selesai.
// ============================================================

import { useEffect, useRef, useState } from "react";
import { animate, motion, useMotionValue, useTransform } from "framer-motion";
import { RefreshCw } from "lucide-react";

const TRIGGER = 72; // jarak tarik (px) yang memicu muat ulang
const MAX = 110;

export default function PullToRefresh({ onRefresh, children, className = "", innerClassName = "", as: Tag = "div" }) {
  const scrollRef = useRef(null);
  const pull = useMotionValue(0);
  const rotate = useTransform(pull, [0, TRIGGER], [0, 270]);
  const opacity = useTransform(pull, [0, 30, TRIGGER], [0, 0.4, 1]);
  const iconY = useTransform(pull, (v) => v - 44);
  const [refreshing, setRefreshing] = useState(false);
  const refreshRef = useRef(onRefresh);
  refreshRef.current = onRefresh;

  useEffect(() => {
    const el = scrollRef.current;
    let start = null, active = false, busy = false;

    // Kotak scroll di dalam (mis. tabel) yang belum di puncak tidak boleh memicu tarikan
    const innerScrolled = (node) => {
      for (let n = node; n && n !== el; n = n.parentElement) if (n.scrollTop > 0) return true;
      return false;
    };
    const down = (e) => {
      start = !busy && e.touches.length === 1 && el.scrollTop <= 0 && !innerScrolled(e.target)
        ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
      active = false;
    };
    const move = (e) => {
      if (!start) return;
      const dx = e.touches[0].clientX - start.x, dy = e.touches[0].clientY - start.y;
      if (!active) {
        if (Math.abs(dx) > Math.abs(dy) || dy < 0) { if (Math.hypot(dx, dy) > 6) start = null; return; }
        if (dy < 8) return;
        active = true;
      }
      e.preventDefault();
      pull.set(Math.min(MAX, Math.max(0, dy * 0.45)));
    };
    const up = async () => {
      if (!active) return;
      start = null; active = false;
      if (pull.get() < TRIGGER) { animate(pull, 0, { duration: 0.2 }); return; }
      busy = true; setRefreshing(true);
      animate(pull, 60, { duration: 0.15 });
      // Minimal 600 ms supaya ikonnya sempat terlihat
      await Promise.allSettled([refreshRef.current?.(), new Promise((r) => setTimeout(r, 600))]);
      busy = false; setRefreshing(false);
      animate(pull, 0, { duration: 0.25 });
    };
    el.addEventListener("touchstart", down, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", up);
    el.addEventListener("touchcancel", up);
    return () => {
      el.removeEventListener("touchstart", down);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", up);
      el.removeEventListener("touchcancel", up);
    };
  }, [pull]);

  return (
    <div className="relative flex-1 min-h-0 overflow-hidden">
      <motion.div
        className="absolute left-1/2 top-0 z-20 -ml-5 w-10 h-10 rounded-full bg-brand-black text-white flex items-center justify-center pointer-events-none"
        style={{ y: iconY, opacity }}
        role={refreshing ? "status" : undefined}
        aria-label={refreshing ? "Memuat ulang" : undefined}
        aria-hidden={refreshing ? undefined : true}
      >
        <motion.span style={{ rotate: refreshing ? 0 : rotate }} className="flex">
          <RefreshCw size={18} className={refreshing ? "animate-spin" : ""} />
        </motion.span>
      </motion.div>
      <Tag ref={scrollRef} data-scroll-root="" className={`h-full overflow-y-auto overscroll-y-contain scrollbar-thin ${className}`}>
        <motion.div style={{ y: pull }} className={innerClassName}>{children}</motion.div>
      </Tag>
    </div>
  );
}
