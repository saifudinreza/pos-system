// ============================================================
// toastStore, pesan singkat di layar (pengganti alert() bawaan browser)
//
// Pakai: toast("Struk terkirim") · toast("Gagal", "error") · toast("Lunas", "success")
// Ditampilkan components/mobile/Toaster.jsx (dipasang di layout dashboard & kasir).
// ============================================================

import { create } from "zustand";

let nextId = 1;

const useToastStore = create((set) => ({
  toasts: [],
  // Paling banyak 3 sekaligus, yang terlama digeser keluar
  add: (message, tone = "info") =>
    set((s) => ({ toasts: [...s.toasts, { id: nextId++, message, tone }].slice(-3) })),
  remove: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export const toast = (message, tone) => useToastStore.getState().add(message, tone);

export default useToastStore;
