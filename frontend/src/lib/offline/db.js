// ============================================================
// offline/db.js, database lokal kasir (IndexedDB lewat Dexie)
//
// Analogi: buku catatan di laci kasir. Berisi salinan daftar produk
// (supaya kasir tetap bisa jualan saat internet mati) dan nota yang belum
// sempat dikirim ke server (outbox).
//
// Tabel:
//  - products   : salinan katalog dari GET /api/sync/catalog
//  - categories : salinan kategori
//  - meta       : key-value (tenant_id, server_time terakhir, shift, info toko)
//  - outbox     : order offline yang menunggu/hasil POST /api/sync/orders
//                 status: pending | done | rejected
//  - parked     : keranjang yang disimpan sementara (lihat parked.js)
//
// Katalog boleh dihapus kapan saja (bisa diunduh ulang). Outbox TIDAK pernah
// dihapus otomatis selama masih pending: isinya uang yang sudah diterima.
// Lihat docs/offline-pwa-plan.md.
// ============================================================

import Dexie from "dexie";

export const db = new Dexie("kasirai-offline");

db.version(1).stores({
  products:   "id, category_id, name",
  categories: "id, name",
  meta:       "key",
  outbox:     "client_uuid, status, tenant_id, created_at",
});

// Versi 2 hanya menambah tabel; tabel dan isi versi 1 tetap utuh
db.version(2).stores({
  parked: "++id, tenant_id",
});

/** Baca satu nilai meta (undefined kalau belum ada). */
export async function getMeta(key) {
  return (await db.meta.get(key))?.value;
}

/** Simpan beberapa nilai meta sekaligus: setMeta({ a: 1, b: 2 }). */
export async function setMeta(values) {
  await db.meta.bulkPut(Object.entries(values).map(([key, value]) => ({ key, value })));
}

/**
 * Hapus salinan katalog & meta (mis. logout atau ganti toko).
 * Outbox dan pesanan tersimpan sengaja tidak disentuh.
 */
export async function clearCatalog() {
  await db.transaction("rw", db.products, db.categories, db.meta, async () => {
    await db.products.clear();
    await db.categories.clear();
    await db.meta.clear();
  });
}
