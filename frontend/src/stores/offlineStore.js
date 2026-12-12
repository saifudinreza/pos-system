// ============================================================
// offlineStore.js, status koneksi & sinkronisasi kasir offline
//
// Diisi oleh lib/offline/sync.js, dibaca header kasir (indikator) dan
// halaman kasir (mode offline: Midtrans & buka/tutup shift dinonaktifkan).
//
// "online" di sini = server BENAR-BENAR terjangkau (request terakhir sukses),
// bukan sekadar navigator.onLine, yang tetap true saat Wi-Fi tersambung
// tapi internetnya mati.
// ============================================================

import { create } from "zustand";

const useOfflineStore = create((set) => ({
  online:       true,   // server terjangkau?
  syncing:      false,  // sedang kirim outbox / unduh katalog
  pendingCount: 0,      // order offline yang belum terkirim
  rejectedCount: 0,     // order yang ditolak server (perlu dicek admin)
  oldestPendingAt: null, // ISO, order pending paling lama (peringatan > 24 jam)
  lastSyncAt:   null,   // ISO, terakhir katalog berhasil diunduh
  catalogReady: false,  // katalog lokal sudah pernah terisi

  setStatus: (patch) => set(patch),
}));

export default useOfflineStore;
