// ============================================================
// offline/flags.js, teks penjelasan sync_flags order kasir offline
//
// Backend (OfflineOrderSyncService) menandai order offline yang perlu dicek
// admin, tanpa menolaknya (uang sudah diterima). Di sini tiap tanda diubah
// jadi kalimat untuk halaman Pesanan.
// ============================================================

import { formatCurrency } from "@/lib/utils";

/**
 * describeSyncFlag, ubah satu flag jadi kalimat.
 * @param {{type:string}} flag
 * @param {(id:number)=>string} productName nama produk dari item order
 */
export function describeSyncFlag(flag, productName = (id) => `#${id}`) {
  switch (flag.type) {
    case "stock_negative":
      return `Stok ${productName(flag.product_id)} di sistem hanya ${flag.stock}, terjual ${flag.quantity}. Stok jadi minus, cek stok fisik.`;
    case "price_changed":
      return `Harga ${productName(flag.product_id)} di kasir ${formatCurrency(flag.price_seen)}, harga sistem ${formatCurrency(flag.price)}. Order memakai harga sistem.`;
    case "discount_capped":
      return `Diskon di kasir ${formatCurrency(flag.discount_seen)} melebihi subtotal menurut harga sistem, dibatasi jadi ${formatCurrency(flag.discount)}.`;
    case "total_changed":
      return `Pelanggan ditagih ${formatCurrency(flag.total_seen)}, sistem mencatat ${formatCurrency(flag.total)} (selisih ${formatCurrency(Math.abs(flag.total - flag.total_seen))}). Cek uang di laci.`;
    case "product_inactive":
      return `${productName(flag.product_id)} sudah dinonaktifkan saat order ini masuk.`;
    case "tax_changed":
      return Number(flag.tax_rate) > 0
        ? "Order ini memungut PPN 11% di kasir, padahal setelan toko saat sinkron tidak memungut PPN. Order mengikuti yang dibayar pelanggan."
        : "Order ini tanpa PPN di kasir, padahal setelan toko saat sinkron memungut PPN. Order mengikuti yang dibayar pelanggan.";
    case "clock_skew":
      return "Jam perangkat kasir tidak wajar, waktu order memakai jam server saat sinkron.";
    case "late_sync":
      return "Order baru terkirim lebih dari 3 hari setelah transaksi.";
    case "no_shift":
      return "Tidak ada shift terbuka, order tidak masuk rekap shift mana pun.";
    case "shift_closed":
      return "Shift sudah ditutup sebelum order ini terkirim, rekap kas shift itu belum memuatnya.";
    case "shift_reassigned":
      return "Shift dari perangkat tidak dikenali, order dimasukkan ke shift yang sedang terbuka.";
    default:
      return flag.type;
  }
}
