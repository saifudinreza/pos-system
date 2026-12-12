# Rencana Teknis: Kasir Offline (PWA), Tahap 1

Status: rencana, belum dikerjakan. Disusun 12 Desember 2026.

Tujuan: halaman `/kasir` tetap bisa dipakai saat internet putus (pembayaran tunai & QRIS toko),
lalu transaksi otomatis tersinkron ke server saat online lagi. Dashboard, laporan, AI, Midtrans
tetap butuh internet. Tahap 2 (Capacitor/Play Store + printer Bluetooth) dibangun di atas ini.

## 1. Ruang lingkup

| Fitur | Offline? | Catatan |
|---|---|---|
| Buka halaman `/kasir` | Ya | Di-cache service worker |
| Lihat & cari produk/kategori | Ya | Dari IndexedDB, snapshot terakhir |
| Keranjang, hitung total + PPN 11% | Ya | Logika sama dengan backend |
| Bayar tunai | Ya | Masuk outbox |
| QRIS toko (manual) | Ya | Gambar QRIS di-cache, konfirmasi manual kasir |
| Midtrans (QRIS dinamis, VA, e-wallet) | Tidak | Tombol dinonaktifkan + label "butuh internet" |
| Struk WhatsApp | Ditunda | Dikirim server setelah order tersinkron |
| Buka/tutup shift | Tidak (fase 1) | Shift harus sudah dibuka saat online; lihat poin 5 |
| Tambah/edit produk dari kasir | Tidak | |
| AI, laporan, dashboard | Tidak | |

## 2. Arsitektur

```
[ /kasir UI ] ── baca ──> [ IndexedDB (Dexie) ]  <── pull katalog ── GET /api/sync/catalog
      │                        │ outbox
      └── checkout ──> tulis order ke outbox ── push ──> POST /api/sync/orders (batch, idempoten)
```

- **Satu jalur checkout**: saat online pun order ditulis ke outbox dulu, lalu langsung di-push.
  Jadi tidak ada dua kode berbeda (online vs offline) yang bisa berselisih. Midtrans tetap jalur
  online lama (`POST /orders` lalu `POST /transactions`).
- **Server tetap sumber kebenaran**: harga, stok, PPN dihitung ulang di server saat sync;
  angka di perangkat hanya untuk struk sementara. Kalau berbeda, server yang menang dan selisihnya
  dicatat (lihat poin 4).

## 3. Perubahan backend (Laravel)

### 3.1 Migration
- `orders.client_uuid` (char 36, nullable, **unique**), kunci idempotensi dari perangkat.
- `orders.source` enum `online|offline` default `online`.
- `orders.device_created_at` (timestamp nullable), jam transaksi di perangkat.
- `orders.sync_flags` (json nullable), catatan konflik: harga berubah, stok minus, produk nonaktif.
- Migration harus SQLite-safe (PHPUnit `:memory:`), ikuti pola migration lain.

### 3.2 Endpoint baru (grup `role:admin,kasir,developer`)
- `GET /api/sync/catalog?since=<iso>`: produk aktif + kategori + info QRIS toko + shift aktif +
  `server_time`. `since` untuk delta (pakai `updated_at`, sertakan produk yang dinonaktifkan supaya
  perangkat bisa menghapusnya). Hormati `productReadLimits()` (Free 50), pakai `array_key_exists`
  bukan `??` (lihat CLAUDE.md poin 8).
- `POST /api/sync/orders`: body `{ orders: [ { client_uuid, device_created_at, items:[{product_id,
  quantity, price_seen}], payment_method: cash|qris, amount_tendered, customer_phone, notes } ] }`,
  maks 50 per batch. Balasan per order: `{ client_uuid, status: created|duplicate|rejected,
  order_number, flags }`.
  - `duplicate`: `client_uuid` sudah ada, kembalikan order lama (aman dikirim ulang).
  - `rejected` hanya untuk hal fatal (produk milik tenant lain, payload rusak). Stok kurang **bukan**
    alasan menolak: barang sudah berpindah tangan di dunia nyata.
- Throttle: masuk limiter global `api` (120/menit user login), cukup karena batch.

### 3.3 Service `OfflineOrderSyncService`
Ekstrak logika inti `OrderController::store()` + `TransactionController::payCash()` ke service
supaya dipakai bersama, lalu untuk tiap order offline:
1. Cek `client_uuid`, kalau ada langsung `duplicate`.
2. `DB::transaction`: `lockForUpdate` produk, **izinkan stok minus** + flag `stock_negative`,
   snapshot `price`/`cost` dari server, flag `price_changed` kalau beda dari `price_seen`.
3. Cari shift: shift yang terbuka pada `device_created_at` (atau shift aktif), kalau tidak ada maka
   flag `no_shift` dan order tetap disimpan (jangan buang uang yang sudah diterima).
4. Buat order `status=paid`, transaksi `settlement` dengan `payment_method` cash/qris, `paid_at =
   device_created_at`, catat `InventoryService::record(... 'sale' ...)`.
5. Setelah commit: dispatch `SendWhatsAppReceipt` kalau ada `customer_phone`.
- Validasi `device_created_at`: tolak yang lebih dari 7 hari lalu atau lebih dari 5 menit di masa
  depan (jam HP salah), pakai jam server + flag `clock_skew`.
- **Paket Free**: QRIS toko memang boleh untuk semua paket (issue #27), Midtrans tidak ikut sync.

### 3.4 Perbaiki `Order::generateOrderNumber()`
Sekarang `count() + 1` lintas tenant, rawan nomor kembar saat banyak order masuk bersamaan (sync
batch memperparah). Ganti ke nomor yang aman konkurensi, misal `ORD-YYYYMMDD-` + 6 karakter acak
dari ULID, atau counter per hari dengan `lockForUpdate` di tabel counter. Tambahkan unique index
`order_number` kalau belum ada.

### 3.5 Laporan
- Laporan & tutup shift memakai `paid_at`/`device_created_at`, bukan `created_at` sync.
- Halaman Pesanan: badge "Offline" + daftar order ber-`sync_flags` untuk dicek admin.

## 4. Perubahan frontend (Next.js)

### 4.1 Dependency
- `dexie` + `dexie-react-hooks`: IndexedDB.
- `@serwist/next` (penerus next-pwa): service worker. Cek kompatibilitas dengan Next 14 sebelum
  pasang; alternatif: service worker tulisan sendiri di `public/sw.js` (cukup untuk cache
  `/kasir` + aset `_next/static`).
- `uuid` (atau `crypto.randomUUID()`, sudah tersedia di browser modern).

### 4.2 Database lokal (`src/lib/offline/db.js`)
```js
db.version(1).stores({
  products:   "id, category_id, name, barcode, updated_at",
  categories: "id, name",
  meta:       "key",                       // last_sync_at, server_time_offset, qris, shift
  outbox:     "client_uuid, status, created_at", // pending | syncing | done | rejected
});
```
- Data per tenant: simpan `tenant_id` di `meta`; saat login tenant berbeda atau logout, hapus semua
  tabel (perangkat bisa dipakai bergantian).

### 4.3 Sinkronisasi (`src/lib/offline/sync.js`)
- `pullCatalog()`: saat buka `/kasir`, tiap 5 menit, dan saat event `online`.
- `pushOutbox()`: saat event `online`, setelah checkout, dan interval 30 detik selama ada pending.
  Kirim batch, tandai `done`/`rejected` sesuai balasan, backoff eksponensial kalau gagal jaringan.
- Jangan pakai Background Sync API sebagai satu-satunya pemicu (tidak ada di iOS/Safari).

### 4.4 UI kasir
- Indikator status di header kasir: "Online", "Offline, N transaksi menunggu", "Menyinkron...".
- Grid produk membaca dari Dexie (`useLiveQuery`), bukan langsung `productService.getAll()`.
- Tombol Midtrans disabled saat offline. Tunai & QRIS toko tetap aktif.
- Struk sementara menampilkan nomor lokal (`OFF-xxxx`), lalu diganti `order_number` setelah sync.
- Peringatan kalau ada order tertunda lebih dari 24 jam, dan cegah logout selama outbox belum
  kosong (atau minta konfirmasi tegas, karena logout menghapus data lokal).

### 4.5 Auth & middleware
- `src/middleware.js` membaca cookie token: saat offline, halaman `/kasir` disajikan dari cache SW,
  jadi middleware tidak terpanggil. Pastikan SW hanya meng-cache response `/kasir` milik user yang
  login, dan cache dihapus saat logout.
- Tambahkan `sw.js` (dan `workbox-*.js` kalau pakai Serwist) ke exclusion `matcher` middleware,
  sama seperti file PWA lain (lihat CLAUDE.md, gotcha middleware).
- Token Sanctum: pastikan masa berlaku cukup panjang untuk offline beberapa hari, dan tangani 401
  saat sync (minta login ulang, outbox **tidak** dihapus).

## 5. Keputusan yang perlu dari owner

1. **Stok minus saat sync**: diizinkan + ditandai (rekomendasi), atau ditolak?
2. **Batas waktu offline**: berapa lama kasir boleh offline sebelum wajib online (rekomendasi 3 hari)?
3. **Shift**: fase 1 wajib buka shift saat online (rekomendasi). Buka/tutup shift offline masuk fase berikutnya.
4. **Format nomor order** baru (poin 3.4) dan apakah nomor lama tetap berlaku.

## 6. Testing

Backend (PHPUnit, sqlite `:memory:`), file baru `tests/Feature/OfflineSyncTest.php`:
- order offline tersimpan, stok berkurang, ledger tercatat, `paid_at = device_created_at`
- kirim ulang `client_uuid` yang sama maka `duplicate`, stok tidak berkurang dua kali
- stok kurang maka order tetap dibuat + flag `stock_negative`
- harga berubah maka harga server dipakai + flag `price_changed`
- produk tenant lain maka `rejected` (isolasi tenant)
- catalog delta menghormati limit Free 50 dan TenantScope
- `generateOrderNumber` unik untuk banyak order beruntun
- `device_created_at` di masa depan/terlalu lama maka di-clamp + flag

Frontend / E2E (TestSprite + manual):
- Chrome DevTools > Network > Offline: transaksi tunai, reload halaman, online lagi, cek order masuk.
- Dua tab/perangkat offline menjual produk stok 1 yang sama.
- Uji di HP Android nyata (Chrome) dan iPhone Safari (Add to Home Screen).
- **Jangan** uji sync terhadap `.env` yang menunjuk TiDB production (lihat CLAUDE.md).

## 7. Urutan kerja (PR kecil-kecil)

1. Backend: migration + `OfflineOrderSyncService` + `POST /sync/orders` + test. (2-4 hari)
2. Backend: `GET /sync/catalog` + perbaikan `generateOrderNumber` + test. (1-2 hari)
3. Frontend: Dexie + pull katalog, grid kasir baca dari lokal. (2-3 hari)
4. Frontend: outbox + push + indikator status + checkout tunai/QRIS lewat outbox. (3-4 hari)
5. Service worker + cache `/kasir` + matcher middleware + uji offline penuh. (2-3 hari)
6. Laporan/pesanan: badge offline & daftar konflik. (1-2 hari)

Perkiraan total 2-3 minggu kerja efektif.
