# SiKasirAI Android (Capacitor)

Aplikasi Android yang membungkus **https://sikasirai.com/kasir** di WebView, plus plugin native untuk **printer thermal Bluetooth**.

## Cara kerja

- **Konten diambil langsung dari website** (`server.url` di `capacitor.config.json`).
  - Setiap deploy Vercel otomatis ikut ke aplikasi, tanpa update di Play Store.
  - Update Play Store hanya perlu kalau ada perubahan di folder ini, misalnya plugin, ikon, atau izin.
- **Offline** memakai mesin yang sama dengan PWA: service worker, IndexedDB, dan outbox.
  - Syaratnya, aplikasi pernah dibuka sekali saat online.
  - Kasir juga harus login dengan "Tetap masuk di perangkat ini".
  - Kalau dibuka pertama kali tanpa internet, muncul `www/offline.html`.
- **Printer**:
  - Plugin `KasirPrinter` ada di `android/app/src/main/java/com/sikasirai/app/KasirPrinterPlugin.java`.
  - Plugin memakai Bluetooth Classic SPP, yang dipakai printer thermal 58/80mm umum (EPPOS, Panda, Xprinter, dll.).
  - Web memanggilnya lewat `frontend/src/lib/printer/native.js`; isi struk disusun ke format ESC/POS di `frontend/src/lib/printer/escpos.js`.
  - Di browser biasa, tombol "Print Struk" tetap memakai `window.print()`.

## Yang perlu disiapkan (sekali)

1. **Android Studio** (versi terbaru): https://developer.android.com/studio
   - Sudah termasuk Android SDK dan JDK 21. JDK 17 yang ada di laptop sekarang tidak cukup untuk Capacitor 9.
2. **Node.js 24+**.
3. Untuk rilis: **akun Google Play Console** (biaya sekali USD 25): https://play.google.com/console

## Menjalankan di HP (debug)

```bash
cd mobile
npm install
npx cap sync android     # salin config & plugin ke proyek Android
npx cap open android     # buka di Android Studio
```

Lalu siapkan HP:
1. Aktifkan **Opsi pengembang** dan **USB debugging** di HP Android.
2. Sambungkan HP dengan kabel USB.
3. Di Android Studio, pilih HP tersebut lalu tekan **Run ▶**.

APK debug tanpa Android Studio: `npm run apk:debug`. Hasilnya ada di `android/app/build/outputs/apk/debug/app-debug.apk`.

## Uji printer

1. Nyalakan printer, lalu pair lewat **Pengaturan > Bluetooth** di HP. PIN biasanya `0000` atau `1234`.
2. Di aplikasi, lakukan transaksi lalu tekan **Print Struk**.
3. Saat pertama kali:
   - Android meminta izin "Perangkat di sekitar". Pilih **Izinkan**.
   - Pilih printer dan ukuran kertas (58/80mm). Pilihan disimpan di HP.
4. Untuk ganti printer, gunakan tautan "Printer: … ganti" di bawah struk.

## Rilis ke Play Store

1. Buat kunci rilis, **sekali saja, dan simpan cadangannya baik-baik**.
   Kalau kunci hilang, aplikasi tidak bisa di-update lagi, kecuali memakai Play App Signing.
   ```bash
   keytool -genkey -v -keystore sikasirai-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias sikasirai
   ```
2. Buat `mobile/android/keystore.properties`. File ini **tidak di-commit**; `*.jks` dan `keystore.properties` sudah ada di `.gitignore`.
   ```properties
   storeFile=../sikasirai-release.jks
   storePassword=...
   keyAlias=sikasirai
   keyPassword=...
   ```
3. Naikkan `versionCode` dan `versionName` di `android/app/build.gradle` setiap kali rilis.
4. Jalankan `npm run aab:release`. Hasilnya ada di `android/app/build/outputs/bundle/release/app-release.aab`.
5. Upload ke Play Console. Mulai dari **Internal testing**, lalu Production.
6. Lengkapi persyaratan Play Console:
   - Kebijakan privasi: `https://sikasirai.com/kebijakan-privasi`
   - Formulir Keamanan Data: aplikasi mengirim data transaksi ke server, dan izin Bluetooth hanya untuk printer.
   - Screenshot dan ikon 512px: pakai `frontend/public/web-app-manifest-any-512.png`.

## Catatan

- Ikon dan splash dibuat dari logo hijau. Untuk mengganti, render ulang PNG di `android/app/src/main/res/mipmap-*` dan `drawable*/splash.png`.
- Export PDF/Excel di halaman laporan belum didukung di dalam aplikasi, karena WebView tidak menangani unduhan blob. Gunakan browser untuk laporan.
- iOS belum dibuat. Folder `ios/` bisa ditambah dengan `npx cap add ios`, tapi butuh Mac dan akun Apple Developer (USD 99/tahun). Selain itu, iOS tidak mendukung Bluetooth Classic untuk printer.
