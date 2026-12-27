"use client";

// Toaster, menampilkan pesan dari toastStore. Di HP muncul di atas navigasi
// bawah; geser ke samping untuk menutup.

import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";
import useToastStore from "@/stores/toastStore";

const ICON = { success: CheckCircle2, error: AlertCircle, info: Info };
const TINT = { success: "text-[#b9d29b]", error: "text-[#f0a48f]", info: "text-[#e5b17f]" };

function Toast({ toast: t, onClose }) {
  const Icon = ICON[t.tone] ?? Info;
  useEffect(() => {
    // Pesan panjang & error tampil lebih lama supaya sempat dibaca
    const id = setTimeout(onClose, Math.max(t.tone === "error" ? 6000 : 3500, t.message.length * 60));
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <motion.div
      layout
      role={t.tone === "error" ? "alert" : "status"}
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95 }}
      drag="x"
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.8}
      onDragEnd={(_, i) => { if (Math.abs(i.offset.x) > 90) onClose(); }}
      className="pointer-events-auto w-full max-w-md flex items-start gap-3 rounded-2xl bg-brand-black text-white pl-4 pr-2 py-2 shadow-[0_16px_40px_-12px_rgba(34,20,13,0.6)]"
    >
      <Icon size={20} className={`shrink-0 mt-2.5 ${TINT[t.tone] ?? TINT.info}`} aria-hidden="true" />
      <p className="flex-1 text-sm font-medium whitespace-pre-line py-2.5">{t.message}</p>
      <button type="button" onClick={onClose} aria-label="Tutup pesan" className="shrink-0 w-10 h-10 flex items-center justify-center text-white/70 hover:text-white">
        <X size={16} />
      </button>
    </motion.div>
  );
}

export default function Toaster() {
  const { toasts, remove } = useToastStore();
  return (
    <div className="fixed inset-x-0 z-[90] px-4 flex flex-col items-center gap-2 pointer-events-none bottom-[calc(var(--bottom-nav)+env(safe-area-inset-bottom)+16px)] lg:bottom-6">
      <AnimatePresence>
        {toasts.map((t) => <Toast key={t.id} toast={t} onClose={() => remove(t.id)} />)}
      </AnimatePresence>
    </div>
  );
}
