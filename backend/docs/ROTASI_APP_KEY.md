# Mengganti APP_KEY

`APP_KEY` mengenkripsi `tenants.midtrans_server_key`. Kalau diganti begitu saja, key Midtrans
semua toko tidak bisa dibaca dan pembayaran digital berhenti. Ikuti urutan ini.

## Langkah

1. Pastikan backend aktif dan versi yang memuat `tenants:reencrypt-keys` sudah ter-deploy,
   dan `APP_KEY` di dashboard Render masih terisi.
2. Buat kunci baru di laptop, jangan disimpan di repo atau dikirim lewat chat:
   `php artisan key:generate --show`
3. Render → service `kasirai-backend-56l1` → **Environment**, ubah dua nilai **sekaligus**:
   - `APP_PREVIOUS_KEYS` = nilai `APP_KEY` yang sekarang
   - `APP_KEY` = kunci baru
4. Simpan dan tunggu deploy selesai. Data lama tetap terbaca selama peralihan.
5. Cek log Render: `Dienkripsi ulang: N, sudah memakai kunci baru: M, gagal dibaca: 0`.
6. Hanya kalau `gagal dibaca: 0`: kosongkan `APP_PREVIOUS_KEYS`, simpan, tunggu deploy.
   Selama `APP_PREVIOUS_KEYS` masih terisi, kunci lama masih diterima.
7. Minta pemilik toko yang memakai Midtrans sendiri memastikan QRIS masih muncul di kasir.

Kalau ada yang gagal dibaca, jangan lanjut ke langkah 6. Kembalikan `APP_KEY` lama kalau perlu;
data yang gagal tidak diubah. Data yang sudah dienkripsi ulang butuh kunci baru, jadi taruh
kunci baru di `APP_PREVIOUS_KEYS` saat mengembalikan.

Pengguna tidak perlu login ulang: token Sanctum tidak memakai `APP_KEY`.
