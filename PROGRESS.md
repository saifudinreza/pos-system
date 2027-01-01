# PROGRESS, KasirAI (Catatan Kemajuan & TODO)

> File ini dicatat oleh agen AI / developer di akhir sesi kerja.
> **Baca dulu sebelum melanjutkan pekerjaan** supaya tahu apa yang sudah
> beres dan apa yang harus dikerjakan berikutnya.

## Status Terakhir

- Tanggal: 27 Desember 2026 (lihat entri terbawah untuk pekerjaan terbaru; terakhir: logo baru di video demo, branch `feat/video-logo-baru`)
- Database: **100% TERMIGRASI & TERISI (SEEDED) KE TIDB CLOUD!** (Cluster: `kasirai-db`, Host: `gateway01.ap-southeast-1.prod.aws.tidbcloud.com`, SSL Active).
- Git: Terakhir commit `docs & config: update database ssl settings and tidb migration progress`.
- Backend Deployment: **Render.com** (bukan Railway/Fly), blueprint `render.yaml` + `backend/.dockerignore` + fix entrypoint env sudah siap di repo. **Sudah di-deploy & live (dikonfirmasi user).**
- Frontend: Berjalan di Vercel (`sikasirai.com`), tinggal update `NEXT_PUBLIC_API_URL` begitu Render aktif.

---

## Fitur yang SUDAH dikerjakan

### 13. Benahi hasil review UI landing (2026-12-09)
- Hamburger mobile: garis pakai `bg-brand-text` (krem), sebelumnya `bg-brand-black` = ink gelap, nyaris tak terlihat.
- Kartu harga di tablet (2 kolom): kartu terakhir `sm:col-span-2` + ditengahkan (max-w-md), kembali 1 kolom di `lg`.
- Video demo: poster `public/landing/sikasirai-demo-poster.svg` (palet hutan & emas), `autoPlay` dicabut, `preload="metadata"`.
- Placeholder password login: "Masukkan password" (bukan ••••••••).
- Tindak lanjut review PR #37: X hamburger sejajar (`translate-y-2`), aksesibilitas hamburger (`aria-expanded`/`aria-controls`, label dinamis, focus ring, menu tertutup `invisible`), skrip inline di `<head>` layout memasang `data-jumped` sebelum hydration (URL `/#harga`), video demo `autoPlay` kembali (frame pertama kuning idealnya di-trim/re-encode), poster SVG tanpa ikon play ganda, label login terhubung ke input (`htmlFor`/`id`).
- Lompat via link `#anchor`/URL ber-hash: `<html data-jumped>` dipasang (LandingNavbar), CSS di globals.css memaksa `[data-reveal]` (Reveal/StaggerItem) langsung tampil penuh.

### 12. Review & komentari seluruh codebase (readability pass)
- **Semua file backend & frontend di-review dan diberi komentar Bahasa Indonesia**:
  docblock di tiap class/method/relasi model, komentar inline di logika non-trivial,
  banner seksi di file besar (routes/api.php, kasir/page.jsx, HeroSection, dst).
- **Perbaikan efisiensi aman**: eager-load N+1 di `ShiftController::index()`
  (`withCount`/`withSum`) & `OrderController::updateStatus()`; buang import/query
  mati (`AiController::stats()` variabel duplikat, `ReportController` import DB
  & `$year` duplikat); extract helper duplikat di frontend (`persistSession` di
  authService, `buildProductFormData` di productService); buang dead code di
  halaman (import/variabel/console.log mati).
- **Bug fix nyata #1, unduhan PDF/Excel korup**: interceptor sukses `lib/axios.js`
  men-`JSON.stringify` SEMUA respons objek, termasuk Blob → file export jadi `"{}"`.
  Fix: guard `response.config?.responseType === "blob"` → respons biner dilewati.
- **Bug fix nyata #2, chart bulanan MySQL-only**: `ReportController::sales()`
  (`period=monthly`) memakai `MONTH(paid_at)` (MySQL-only, melanggar CLAUDE.md
  point 9 & bakal error kalau ada test sqlite). Fix: ambil `paid_at, amount`,
  kelompokkan per bulan di PHP via Carbon (`groupBy` + `sortKeys`), output identik.
-  **Temuan potensial yang TIDAK diubah (perlu validasi bisnis)**:
  1. `TransactionController::payCash()` mengambil transaksi status APA PUN untuk
     order, pending QRIS bisa ke-mark settlement cash & reuse midtrans_order_id.
  2. `ShiftController::open()` hardcode `shift_number => 1` (tidak pernah increment).
  3. `InsightController::index()` developer tenant null → selalu kosong.
  4. `ProductController::Cache::forget('products_all')` no-op (index tak pernah cache).
  5. Frontend `aiStore` fallback kuota `Math.max(0, remaining - 1)`, `remaining = null`
     (unlimited) jadi 0 di UI.
  6. `ReportController::sales()` `MONTH()` sudah di-fix (lihat di atas), sisanya
     hanya temuan; kalau mau dikerjakan, bahas dulu karena menyentuh alur uang.
- Test baru: `SalesReportChartTest` (2 test). Total 69 test.

---

## Fitur yang SUDAH dikerjakan

### 11. Lupa Password (reset via email)
- **UPDATE (OTP)**: alur link diganti **kode OTP 6 digit** (blok "Alur/Backend/Frontend" di
  bawah ini adalah versi LINK LAMA, hanya untuk sejarah). Alur sekarang: `/forgot-password`
  satu halaman 3 tahap (email → OTP + password baru → sukses). `POST /api/forgot-password`
  buat OTP (`random_int`, disimpan **ter-hash** di Cache `pwd_otp:{email}`, TTL 10 menit,
  hangus setelah 5 kali salah, jeda kirim ulang 60 detik `pwd_otp_cd:{email}`), lalu
  `POST /api/reset-password {email, otp, password, password_confirmation}` verifikasi + ganti
  password + cabut semua token Sanctum. Tanpa migration baru; `PasswordBroker` tidak dipakai
  lagi. `ResetPasswordMail(user, otp, expiresMinutes=10)` tetap `ShouldQueue`. Halaman
  `/reset-password` & route publiknya dihapus. 82 test lolos (`PasswordResetTest` 12 test).
- **AKAR MASALAH email tidak terkirim (21 Sep 2026)**: log Render `Unable to connect to
  smtp.gmail.com:587 (Connection timed out)`, Render memblokir port SMTP keluar, jadi
  Gmail SMTP tidak bisa dipakai (bukan soal App Password/OAuth). Solusi: kirim via **Resend
  (HTTPS API)**: `composer require resend/resend-php`, `MAIL_MAILER=resend`, env `RESEND_API_KEY`,
  `MAIL_FROM_ADDRESS=noreply@sikasirai.com` (harus domain terverifikasi di Resend), `render.yaml`
  & `entrypoint.sh` disesuaikan. `ResetPasswordMail` diberi `$tries=2`/`$timeout=30` supaya
  email macet tidak menyandera worker queue tunggal (job WhatsApp/AI ikut tertahan).
  **Tinggal manual**: daftar Resend → verifikasi domain sikasirai.com di DNS Domainesia →
  buat API key → isi env di Render (`MAIL_MAILER=resend`, `RESEND_API_KEY`, `MAIL_FROM_ADDRESS`),
  hapus `MAIL_USERNAME`/`MAIL_PASSWORD`, cabut App Password Gmail lama.
- **STATUS 22 Sep 2026: OTP via Resend BERHASIL di production & domain `sikasirai.com` sudah
  VERIFIED di Resend** (DNS di Domainesia: DKIM TXT `resend._domainkey`, CNAME `rsend` & `send`,
  TXT `_dmarc`). `MAIL_FROM_ADDRESS=noreply@sikasirai.com` (sama dengan `render.yaml`), jadi
  OTP bisa dikirim ke SEMUA user, bukan hanya pemilik akun Resend. Jangan hapus record DNS
  Resend tsb. **Tinggal**: tes kirim OTP ke email user selain pemilik akun Resend; pastikan
  App Password Gmail lama & API key Resend lama sudah dicabut.
- **Alur (lama, versi link)**: login page → "Lupa password?" → `/forgot-password` → isi email →
  `POST /api/forgot-password` → email berisi link
  `{FRONTEND_URL}/auth/reset-password?token=...&email=...` (berlaku 60 menit,
  sekali pakai) → `POST /api/reset-password` → password diganti & semua token
  Sanctum dicabut (harus login ulang).
- **Backend**:
  - `AuthController::forgotPassword()`, pakai `Password::broker()->createToken()`
    (tabel `password_reset_tokens` sudah ada dari migration bawaan Laravel!),
    balasan pesan SAMA untuk email terdaftar/tidak (anti user-enumeration).
  - `AuthController::resetPassword()`, `Password::broker()->reset()` (cek hash
    token + kadaluarsa 60 menit + hapus token setelah dipakai), `Password::min(8)`,
    cabut semua token Sanctum user.
  -  **Gotcha nama bentrok**: `Illuminate\Support\Facades\Password` vs
    `Illuminate\Validation\Rules\Password` sama-sama dipakai, facade di-alias
    `PasswordBroker` (kalau lupa, PHP fatal error).
  - `app/Mail/ResetPasswordMail.php` + blade `resources/views/emails/reset-password.blade.php`
    (desain neobrutal inline, bahasa Indonesia).
  - Routes `POST /api/forgot-password` & `POST /api/reset-password`, keduanya
    `throttle:5,1` (anti brute-force, sama seperti login/register).
  - `config/services.php` → `frontend_url` dari env `FRONTEND_URL`
    (`.env.example` sudah ada default `https://your-frontend.vercel.app`).
  - `.env.example`: blok Mail diganti SMTP Gmail (`MAIL_MAILER=smtp`,
    `MAIL_SCHEME=smtp` (BUKAN `tls`, Symfony Mailer hanya kenal `smtp`/`smtps`; port 587
    otomatis STARTTLS), Laravel 11 pakai `MAIL_SCHEME`, BUKAN `MAIL_ENCRYPTION`,
    `smtp.gmail.com:587`, App Password 16 karakter).
- **Frontend**:
  - `/forgot-password` (state idle → sending → sent; ajakan cek spam) &
    `/reset-password` (baca `?token` & `?email`, validasi konfirmasi + min 8,
    state sukses → link ke login; tampilan "link tidak valid" kalau token
    kosong).
  - Login page: link "Lupa password?" di bawah input password.
  - `authService.js`: `forgotPassword()` & `resetPassword()`.
  - `middleware.js` PUBLIC_ROUTES: + `"/forgot-password"`, `"/reset-password"`.
- Test: `PasswordResetTest` (7 test).
- **Fix 21 Sep 2026**: link di email dulu `/auth/reset-password` (404), sekarang
  `/reset-password` (URL asli halaman; `(auth)` cuma folder pengelompok). `render.yaml`
  + `MAIL_MAILER=smtp` (sebelumnya default `log` = email tidak terkirim). 7 test lolos.
- **Fix 20 Sep 2026 (lanjutan)**: `POST forgot-password` 500 di production. `ResetPasswordMail`
  kini `ShouldQueue` (email dikirim worker, request tidak lagi menunggu SMTP);
  `entrypoint.sh` default `LOG_CHANNEL=stderr` supaya error Laravel tampil di tab Logs Render;
  bug seeder `DatabaseSeeder` (`$this->call(RepairNabilaTenant)` → `$this->command->call('kasirai:repair-nabila')`).
  77 test lolos. Email harus pakai **App Password Gmail** (bukan password akun).
- **Tinggal manual di Render**: isi `MAIL_USERNAME` + `MAIL_PASSWORD` (App Password Gmail
  16 karakter), redeploy, lalu uji dari sikasirai.com/forgot-password. Kalau timeout,
  kemungkinan port SMTP diblokir plan gratis Render → pindah ke Resend (HTTPS).

---

### 10. Pindah tenant user (fix akun nabila)
- **Insiden**: produk & kategori akun `nabila@gmail.com` "hilang" di production.
  Penyebab: endpoint sementara `/setup-nabila` (commit `4c88982`/`ce14000`) memakai
  `firstOrCreate(['slug'=>'nabila'])` + `updateOrCreate` yang memaksa `tenant_id` user
  pindah ke tenant baru "Nabila Store" yang kosong (tenant 20), padahal data 20 produk
  & 6 kategori ada di tenant 2 "maung store". Data tidak pernah hilang, user salah tenant.
- **Fix kode**: `UserController::update()` kini menerima `tenant_id` (validasi
  `exists:tenants,id`, hanya developer yang boleh, selain developer → 403), plus audit
  log `tenant_moved`. Endpoint `/setup-nabila` **dihapus** dari `routes/api.php`.
- **Eksekusi production** (via API developer): user nabila (id 2) dipindah ke tenant 2,
  tenant 20 "Nabila Store" dihapus. Terverifikasi: 20 produk + 6 kategori tampil, plan pro.
- Test: `UserTenantMoveTest` (3 test).

### 1. Inventory Movement Ledger
- Tabel `inventory_movements` + `InventoryService::record()`.
- Tercatat otomatis saat: order dibuat (`sale`), order dibatalkan (`cancel`),
  restock (`restock`), transaksi Midtrans (sale/cancel).
- Snapshot `before_stock`/`after_stock` per pergerakan.
- Endpoint `GET /api/products/{id}/movements` (riwayat per produk).
- Test: `InventoryLedgerTest`.

### 2. Audit Log (traceability aksi admin)
- Tabel `audit_logs` + `AuditLogService::log()`.
- Dicatat untuk: create/update/delete produk, restock, role change,
  aktif/nonaktif user, update tenant, ganti plan.
- Test: bagian dari `InventoryLedgerTest`.

### 3. Customer (CRM ringan)
- Tabel `customers` + auto-capture: kasir isi No. HP di POS → pelanggan
  dibuat/dicari otomatis (`Customer::findOrCreateByPhone`, nomor dinormalisasi
  ke format 62) → `orders.customer_id` tertaut.
- Backfill nomor HP lama dari order → tabel customers.
- Endpoint admin: `GET /api/customers` (daftar + agregat orders/total belanja,
  search nama/HP), `GET /api/customers/{id}` (detail + 20 order terbaru).
- Frontend: halaman `/customers` + menu sidebar "Pelanggan".
- Test: `CustomerListTest` (5 test).

### 4. AI Business Insight + Forecast Penjualan
- `ForecastService`, prediksi 7 hari (deterministik, gratis, tanpa LLM):
  rata-rata per hari-of-week dari 35 hari terakhir. Endpoint `GET /api/reports/forecast`.
- `InsightService` + `InsightController`, AI menulis insight (penjualan/stok/
  pelanggan) dari data 3 periode; fallback templated kalau LLM error/offline.
  Endpoint `GET /api/insights` & `POST /api/insights/generate` (throttle 5/menit).
- Tabel `ai_insights`.
- Frontend: dashboard → section "Wawasan KasirAI" + kartu "Forecast 7 Hari".
- Test: `ForecastInsightTest` (5 test).

### 5. Product Cost & Profit
- Kolom `products.cost` (harga modal) + `order_items.cost` (snapshot saat
  transaksi → COGS akurat historis).
- **Bug fix**: `cost` tidak ada di `$fillable` Product → sebelumnya divalidasi
  tapi tidak tersimpan (mass assignment membuangnya).
- Laporan penjualan: summary baru `total_cogs`, `gross_profit`, `profit_margin`;
  `top_products` menyertakan `total_cogs` & `profit`.
- Frontend: kolom "Modal" + badge margin % di halaman produk; kartu
  COGS / Laba Kotor / Margin di halaman laporan.
- **Export PDF & Excel kini memuat COGS/profit**: `ReportController::downloadSales()`
  eager-load `order.items`, hitung `cogs`/`profit`/`margin` per transaksi, kirim
  `summary` (total_revenue/cogs/gross_profit/margin) ke blade `reports.sales`
  (kolom baru + baris ringkasan) dan `SalesReportExport` (kolom COGS/Laba/Margin
  + blok RINGKASAN di bawah data). Test: `ProfitReportTest` kini 6 test.

### 6. Harga yearly diperbaiki
- `SubscriptionController::PRICES`: yearly Pro & Enterprise dulunya **lebih
  murah dari bulanan** (`100000 < 129000`). Diverifikasi user → keputusan:
  **yearly = monthly × 10 (2 bulan gratis)** → pro `1290000`, enterprise `4990000`.
- Sinkron semua tempat: backend `PRICES` + `PlanGatingTest::test_subscription_prices_match_new_plans`
  + landing `PricingSection` + `upgrade/page.jsx`.
- Bonus fix: kalkulasi badge "Hemat" ikut dibenahi (per bulan / vs bulanan),
  dulu bakal jadi angka negatif dengan harga baru.

### 7. Job Queue (mulai dari roadmap skalabilitas)
- `SendWhatsAppReceipt` job, kirim struk WA jadi **async** dari webhook
  Midtrans (`TransactionController::webhook()`) & `OrderController::updateStatus()`.
  Webhook balas 200 cepat tanpa menunggu respons API Fonnte.
- `ProcessAiJob` + tabel `ai_jobs`, panggilan LLM (Groq/OpenRouter) dipindah
  dari request chat ke queue worker. Endpoint AI (`/ai/query`, `/ai/predict-stock`,
  `/ai/recommend`) kini **202 + `job_id`**, frontend mem-poll
  `GET /api/ai/jobs/{id}` sampai `completed`/`failed`. **Prompt tetap dibangun
  di controller** (masih konteks `auth()` → isolasi tenant aman); job hanya
  memanggil LLM & menulis hasil, tidak ada query database tenant di worker.
- Frontend `aiService.js` meng-poll job di balik layar → `aiStore`/`AISidebar`
  **tidak berubah sama sekali** (tetap menunggu satu promise).
- Queue worker: `entrypoint.sh` sekarang set `QUEUE_CONNECTION=database`
  + jalan `php artisan queue:work` di background.
- Test: `QueueJobTest` (6 test), job LLM sukses/gagal, polling 202→completed,
  403 antarnaya, dispatch WhatsApp on paid, dan job mengimplement `ShouldQueue`.

### 8. Rate limiting global (semua route /api)
- **bootstrap/app.php**: `$middleware->throttleApi('api')` → throttle global untuk
  semua route API, di samping throttle per-route yang ada (login 5,1, AI 10,1,
  insight 5,1).
- **Limiter `api`** di `AppServiceProvider::configureRateLimiting()`:
  - User login → **120 req/menit** per user.
  - Route publik → **60 req/menit per IP**.
  - **Exempt (Limit::none)**: `webhook/*` (Midtrans & retry), `media/*` (browser
    load banyak gambar paralel), `ai/jobs/*` & `ai/usage-today` (frontend polling
    2 detik, sengaja tanpa throttle di design).
- Frontend sudah tangani 429 via interceptor `axios.js` (toast, tanpa logout).
- Test: `RateLimitGlobalTest` (5 test), limiter terdaftar, exemption webhook/
  media/polling, 429 setelah >120 request per user, login tetap 5,1, media lolos
  di burst.

### 9. Redis support (opsional, fallback aman)
- **Client predis** (pure-PHP) sebagai default, Dockerfile `php:8.4-fpm` tidak
  meng-install ekstensi phpredis; `predis/predis` sudah ada di composer.
- `config/database.php`: `REDIS_CLIENT` default `phpredis` → `predis`.
- `entrypoint.sh`: kalau `REDIS_URL` di-set (Render Redis / eksternal) →
  `CACHE_STORE`/`SESSION_DRIVER`/`QUEUE_CONNECTION` otomatis ke `redis`;
  kalau kosong → fallback database/file (perilaku lama, tidak ada perubahan).
- `.env.example`: blok Redis opsional ditambahkan.
- Test: `RedisConfigTest` (2 test), default client predis & fallback non-redis.
-  Belum dideploy pakai Redis sungguhan, tinggal add Redis di Render
  (isi env `REDIS_URL`) lalu redeploy; sisanya otomatis dari entrypoint.

---

## TODO, Belum dikerjakan (lanjutkan dari sini)

### ✅ SELESAI: Deploy backend ke Render.com (sudah dijalankan manual oleh user)
- **Sudah disiapkan di repo**:
  1. `render.yaml` (blueprint) di root, Web Service docker `rootDir: backend`,
     health check `/up`, env var dengan `sync: false` untuk secret.
  2. `backend/.dockerignore`, exclude `.env` lokal, `vendor/`, `node_modules/`,
     `tests/`, dll supaya build context kecil & secret tidak bocor ke image.
  3. `entrypoint.sh`, ditambah env yang selama ini TERLEWAT: `MYSQL_ATTR_SSL_CA`
     & `MYSQL_ATTR_SSL_VERIFY_SERVER_CERT` (TiDB Cloud butuh TLS!), `FRONTEND_URL`
     (default `https://sikasirai.com`), `SANCTUM_STATEFUL_DOMAINS`, blok `MAIL_*`,
     `FONNTE_TOKEN`, `AI_*` limits, `MIDTRANS_NOTIFICATION_URL`, `APP_LOCALE`,
     `LOG_LEVEL`.
  4. Bug fix: `config/database.php` `(bool) env('MYSQL_ATTR_SSL_VERIFY_SERVER_CERT')`
     → `filter_var(..., FILTER_VALIDATE_BOOLEAN)`, sebelumnya string `"false"` di-.env
     jadi `true` di PHP (bug nyata, koneksi TiDB bisa gagal verifikasi cert).
  - Test: 69/69 lolos.
- **Langkah deploy** (manual di dashboard Render, butuh akun + hubungkan GitHub):
  1. Push commit ini ke GitHub.
  2. https://render.com → New → **Blueprint** → pilih repo ini → Render baca `render.yaml`.
  3. Isi secret env (yang `sync: false`) di dashboard: `APP_URL`
     (`https://kasirai-backend.onrender.com`), `APP_KEY` (`php artisan key:generate --show`),
     `DB_HOST` = `gateway01.ap-southeast-1.prod.aws.tidbcloud.com`, `DB_PORT` = `4000`,
     `DB_DATABASE`/`DB_USERNAME`/`DB_PASSWORD` TiDB, `MIDTRANS_*`, `GROQ_API_KEY`,
     `OPENROUTER_API_KEY`, `FONNTE_TOKEN`, `MAIL_USERNAME`/`MAIL_PASSWORD`,
     `R2_*` (akses R2). `MYSQL_ATTR_SSL_CA` biarkan kosong (TLS tanpa verify cert).
  4. Deploy pertama → tunggu live → test `GET {APP_URL}/up` (200) & `/api/check-tenant`.
  5. Update `NEXT_PUBLIC_API_URL` di Vercel ke `https://kasirai-backend.onrender.com`
     (redeploy tanpa cache).
-  Catatan: plan gratis Render tidur setelah ~15 menit idle → cold start; health check
  `/up` sudah ada (Laravel 11 `health:` di `bootstrap/app.php`). Redis opsional tetap
  didukung (isi `REDIS_URL` kalau mau).

### Perlu validasi bisnis
1. **Poin P0 lain dari plan awal**, sesi sebelumnya berjalan berdasarkan daftar
   prioritas user yang tidak tersimpan. Kalau masih ada sisa P0/P1, tempel ulang
   daftarnya supaya bisa diteruskan. Fitur yang sudah dikerjakan sejauh ini adalah
   batch P0: inventory ledger, audit log, CRM customer, AI insight/forecast,
   product cost & profit, export COGS/profit, & harga yearly.

### Catatan skalabilitas (sudah terdokumentasi di CLAUDE.md, belum dikerjakan)
2. ~~Redis untuk CACHE_STORE / QUEUE_CONNECTION / SESSION_DRIVER (saat ini `database`).~~ 
   **SUDAH dikerjakan (kode + fallback)**, §9. Tinggal deploy: add Redis plugin
   di Render, isi env `REDIS_URL`, redeploy. Tanpa `REDIS_URL` tetap jalan
   database/file.
3. ~~Job queue untuk kirim WhatsApp & panggilan AI (saat ini sinkron di webhook/request)~~ 
   **SUDAH dikerjakan**, batch job queue selesai (lihat §7 di "Fitur yang SUDAH dikerjakan").
   Tersisa: InsightService masih memanggil Groq sinkron saat generate (opsional, sudah ada
   fallback templated), dan AI chat async perlu Redis kalau mau dua worker non-blocking.
4. ~~Rate limiting global di `bootstrap/app.php` (saat ini hanya throttle per-route).~~ 
    **SUDAH dikerjakan**, §8 di "Fitur yang SUDAH dikerjakan".

---

## 21 Agustus 2026, Fix: kategori & gambar produk "GONE" di akun nabila (Maung Store)

- **Gejala**: di `nabila@gmail.com` / tenant Maung Store, kategori & gambar produk
  tidak muncul padahal masih ada di DB/R2.
- **Akar masalah**: `TenantScope` (`backend/app/Scopes/TenantScope.php`) menyembunyikan
  seluruh row `products`/`categories` yang `tenant_id`-nya tidak cocok dengan
  `tenant_id` user login. Riwayat commit menunjukkan tenant toko Nabila berulang kali
  dibuat/di-rename/re-assign ("Nabila Store" → "Maung Store", lempar `tenant_id` 2),
  sehingga produk & kategori hasil upload UI **tertinggal di tenant lama (yatim)**.
  Data tidak terhapus, cuma tidak kelihatan di UI, termasuk gambar R2-nya (karena
  `image_url` di-generate dari row produk yang tersembunyi).
- **Fix**:
  - Tambah command idempoten `php artisan kasirai:repair-nabila`
    (`backend/app/Console/Commands/RepairNabilaTenant.php`) yang memindahkan produk &
    kategori **yatim** (milik tenant tanpa user) ke Maung Store, lalu memetakan ulang
    `product.category_id` ke kategori se-nama di tenant yang sama. Aman di DB
    multi-tenant (TIDAK memindahkan toko lain yang sah).
  - Command dipanggil otomatis di akhir `DatabaseSeeder` → self-heal tiap deploy
    (entrypoint jalan `db:seed --force`).
  - Hapus konsolidasi rapuh di `UserSeeder` (jalankan sebelum data ada → no-op, dan
    bisa salah pilih tenant via `Tenant::find(2)`).
- **Cara terapkan di production sekarang**: deploy ulang (atau `railway run php artisan
  kasirai:repair-nabila` di container), kategori & gambar akan kembali tanpa kehilangan
   file R2.

---

## 23 Agustus 2026, Filter tenant di menu Produk & Kategori (akun Developer)

- **Fitur**: akun developer (tenant_id = null, role `developer`) yang sebelumnya melihat
  SEMUA produk & kategori dari semua tenant sekaligus, kini punya **dropdown pilih
  tenant** di halaman Produk & Kategori. Pilih satu tenant → hanya produk/kategori
  tenant itu yang tampil (lebih terorganisir). Default "Semua Tenant" = perilaku lama.
- **Backend**:
  - `ProductController::index()` & `CategoryController::index()` menerima query param
    `tenant_id` yang **hanya dihormati untuk role `developer`** (aman: non-developer
    tetap terisolasi tenant sendiri via TenantScope, param diabaikan).
  - Developer kini **bebas read-limit** (tidak kena cap 50/15 produk/kategori seperti
    plan Free), dev tools lintas tenant tetap pakai pagination normal.
- **Frontend**:
  - `products/page.jsx` & `categories/page.jsx`: selector tenant (`useAuthStore.isDeveloper()`),
    mengambil daftar via `tenantService.getAll()`. Di Produk, `tenant_id` diteruskan ke
    `useProducts` (filter) dan ke dropdown kategori (ikut tenant terpilih).
- **Test**: `TenantIsolationTest` +2 test, developer bisa filter produk/kategori per
  tenant; non-developer tidak bisa cross-tenant lewat param. Total 6 test lolos.
-  **Catatan**: pembuatan produk/kategori oleh developer tetap `tenant_id = null`
  (perilaku lama di `store()`), di luar scope filter ini. Kalau mau developer membuat
  produk ke tenant tertentu, perlu tambah `tenant_id` di payload `store()` (TODO).

---

## 3 Oktober 2026, Unit & security testing Login / Register / Forgot Password (issue #2)

- **Pest 4 terpasang** (dev dependency, `backend/composer.json`) berdampingan dengan PHPUnit; `tests/Pest.php` hanya mengatur folder `Feature/Auth/Pest`.
- **263 test baru** di `backend/tests/Feature/Auth/` (PHPUnit: login, register, forgot/reset, batas input & karakter khusus, token kedaluwarsa; Pest: SQLi, brute force, credential stuffing, CSRF, XSS, token theft, enumeration, phishing). Suite penuh sekarang **345 test lulus**.
- Helper `tests/Support/DisposableAuthUser.php`: data user/tenant baru per test, dihapus di akhir + `assertDatabaseMissing`, guard DB harus sqlite `:memory:`.
- Test yang perilakunya belum sesuai ekspektasi **tidak di-commit** (`backend/tests-private/`, di-gitignore); laporan lengkap di `backend/tests/Feature/Auth/TEST_REPORT_AUTH.md` (di-gitignore, privat karena repo publik).
- **TODO**: tindak lanjuti laporan privat, lalu pindahkan test yang sudah hijau dari `tests-private/` ke `tests/Feature/Auth/`.

---

## 3 Oktober 2026, Kurangi cold start Render (issue #5)

- **Bagian A (keep-alive) AKTIF**: monitor UptimeRobot (HEAD `https://kasirai-backend-56l1.onrender.com/up`, tiap 5 menit, email alert). Jangan tambah monitor kedua. Catatan: URL backend asli ada akhiran `-56l1`, beda dengan komentar di `render.yaml`. **TODO owner**: verifikasi 1 jam (tidak ada event tidur di Render) & cek ada/tidaknya service gratis lain (jatah ±750 jam/bulan).
- **Bagian B (frontend) selesai**: helper baru `frontend/src/lib/warmup.js` (`warmUpBackend()` → `GET {origin}/up`, tidak pernah throw, dedupe request bersamaan, dianggap hangat 5 menit via `sessionStorage`, timeout 90 dtk; origin diturunkan dari `NEXT_PUBLIC_API_URL`, tidak di-hardcode).
- Login: ping lama `GET /api/login` (405) diganti `warmUpBackend()`; overlay kura-kura baru muncul kalau `/up` belum menjawab setelah 800 ms; kalau server tidak terjangkau tampil pesan error dan form tetap bisa dipakai.
- Warm-up diam-diam juga di landing (`components/landing/BackendWarmup.jsx`), register, dan forgot-password.
- CORS dicek langsung di production: `/up` mengirim `access-control-allow-origin: *`, jadi `fetch` biasa cukup (tanpa `no-cors`).
- Teruji: `npm run build` sukses; logika `warmup.js` diuji dengan script Node (dedupe, cache 5 menit, gagal, timeout, env kosong). **Belum diuji manual di browser** (T1-T8 di issue #5, terutama T4/T5 untuk tampilan overlay & pesan error).

---

## 3 Oktober 2026, Video demo marketing Remotion (issue #7)

- Project baru di folder **`video/`** (terpisah dari `frontend/` & `backend/`, `package.json` sendiri, Remotion 4.0.532 dipin). Hasil render: `video/out/sikasirai-demo.mp4` (H.264, 1920x1080, 30 fps, 2:16, audio AAC), **tidak di-commit** (`.gitignore`).
- 8 scene: Intro, Problem, Solution, Demo Login, Demo Kasir (buka shift + keranjang), Demo Transaksi (tunai, QRIS, struk WhatsApp), Demo Laporan (dashboard, laba kotor, export, AI), Outro (manfaat + harga + CTA). Layar aplikasi **dibuat ulang sebagai komponen React** (bukan rekaman layar), data fiktif toko "Kopi Senja" di `video/src/data/demo.ts`. PPN 11% ikut ditampilkan sesuai aplikasi (total contoh Rp 57.720, bukan Rp 52.000 seperti draf issue).
- Musik latar & semua sound effect **dibuat sendiri lewat sintesis** (`npm run audio`), tanpa lisensi pihak ketiga. Detail di `video/CREDITS.md`.
- **Narasi masih PLACEHOLDER** (TTS `id-ID-GadisNeural` via paket tidak resmi `msedge-tts`). **Wajib diganti** (rekaman suara manusia atau TTS berlisensi komersial) sebelum dipublikasikan. Waktu kalimat narasi disimpan di `src/data/vo-timing.json` supaya animasi & caption tersinkron.
- Teruji: `tsc` bersih, render penuh sukses, frame hasil MP4 dicek, audio dicek (puncak 0,94, tanpa clipping). **Belum didengar/ditonton oleh manusia**, jadi sinkron audio-visual dan kenyaringan belum dikonfirmasi.
- **TODO owner** (pertanyaan issue #7 bagian 11): sumber suara final & persetujuan naskah, nama merek "KasirAI" (logo) vs "SiKasirAI" (narasi/domain), maskot kura-kura (tidak dipakai), lokasi unggah video final, review draf.

---

## 3 Oktober 2026, Audit desain: P0 kepercayaan & kebenaran klaim (issue #10)

- **Klaim yang tidak sesuai kode dihapus/dibetulkan** di landing: "trial 14 hari" (tidak ada fitur trial, backend `is_trial => false`), "2.000+ pebisnis", "Multi-Outlet" (diganti kartu "Struk ke WhatsApp" yang memang ada), "Support 7 hari seminggu", "Setup 5 menit", nama model AI ("Groq/LLaMA") di UI pengguna (kini hanya tampil untuk developer), badge "Sistem berjalan normal" (statis), serta teks "14 hari" di meta SEO & JSON-LD (`app/layout.jsx`).
- **Halaman baru**: `/kebijakan-privasi` dan `/syarat-ketentuan` (route group `app/(legal)`, komponen `components/legal/LegalPage.jsx`), ditambahkan ke `OPEN_ROUTES` di `middleware.js` (tidak di-redirect walau sudah login) dan `sitemap.js`. **Isi masih DRAF** dari alur data aplikasi, wajib ditinjau owner/penasihat hukum.
- **FAQ**: `components/landing/FAQSection.jsx` (`#faq`, 8 pertanyaan, semua jawaban dicek ke kode). Link footer yang `href="#"` diganti link nyata; "Dokumentasi" & "Status" dihapus.
- Kontak dipusatkan di `src/lib/contact.js`.
- **Belum dikerjakan (butuh keputusan owner)**: testimoni (komponen `TestimonialsSection` sudah dihapus lewat #38 tanpa pengganti), email resmi domain (P0-9), nama merek KasirAI vs SiKasirAI, klaim fitur Enterprise (lintas cabang, API kustom, training on-site) & "outlet" di halaman Profil, kebijakan pembatalan/refund.
- **Temuan di luar issue**: tidak ada proses otomatis yang menurunkan paket saat langganan berakhir (`expires_at` hanya dipakai untuk tampilan status). Perlu diputuskan apakah user kembali ke Free otomatis.

---

## 4 Oktober 2026, Audit desain: P1 konversi landing page (issue #10)

- **Hero**: foto AI (teks acak, hologram) diganti `HeroProductPreview.jsx`, jendela aplikasi contoh 4 tab (Kasir, Struk WhatsApp, Laporan, AI) dengan label "Contoh tampilan, data fiktif Kopi Senja". Foto latar toko dihapus (juga di section Masalah/Fitur), coretan merah tebal diganti `line-through` tipis, statistik "11%/PDF-XLSX/24/7" diganti tiga manfaat nyata (Rp 0, struk WhatsApp otomatis, QRIS paket Pro).
- **Hierarki CTA**: satu tombol utama hitam per layar ("Mulai Gratis", juga di navbar). Di harga hanya Pro yang hitam. CTA akhir dipisah: Mulai Gratis / Lihat Demo (modal video bersama `DemoVideoModal.jsx`) / tautan kecil Masuk. Kontras teks jaminan dinaikkan.
- **Masalah**: 6 kartu miring jadi 3 kartu lurus. **Fitur**: 3 utama besar (Kasir+struk WA, Laporan laba, AI hitam) + 3 pendukung ringkas; chip label & panel "Fitur Unggulan AI" (duplikat AI Spotlight) dihapus.
- **Harga**: **bug diperbaiki**, toggle Tahunan menampilkan Rp 1.290.000 berlabel "/bulan"; kini "/tahun" + setara per bulan + hemat. Label toggle "Hemat 2 bulan", tabel perbandingan Free/Pro/Enterprise (sinkronkan dengan batas di backend), tanda ✓/✕ pada daftar fitur (sebelumnya ikon kosong).
- `scroll-mt-28` di semua section anchor agar tidak tertutup navbar. Gambar yang tak terpakai (frame1-4, bacground.jpeg) dihapus.
- **Analytics**: `src/lib/analytics.js` (`trackEvent`, aman jika GA belum termuat). Event terpasang: `landing_view`, `cta_click {posisi, tujuan/paket}`. Event aplikasi (register, pesanan pertama, upgrade) menyusul di PR P1-aplikasi.
- Diuji: build sukses; hero, fitur, harga bulanan/tahunan dicek di browser desktop; layout HP 390 px dicek lewat iframe (tanpa overflow horizontal).

---

## 4 Oktober 2026, Audit desain: P1 aktivasi & upgrade di aplikasi (issue #10)

- **Checklist onboarding** (`components/dashboard/OnboardingChecklist.jsx`) di dashboard: tambah produk, buka shift, transaksi pertama, coba AI (khusus yang punya akses AI). Status dari data nyata (total produk, riwayat shift, pesanan lunas, flag `kasirai_ai_used` di localStorage yang di-set `aiStore`). Hilang otomatis kalau selesai atau ditutup (`kasirai_onboarding_dismissed`).
- **Empty state Wawasan**: toko tanpa pesanan lunas melihat ajakan "Wawasan muncul setelah transaksi pertama". **Backend** `InsightService::generateForTenant()` kini tidak memanggil LLM dan menghapus insight lama kalau tidak ada transaksi lunas 30 hari terakhir (sumber teks "Revenu minggu ini 0" yang tadi tampil); test baru `test_generate_insight_skips_llm_when_no_recent_sales`.
- **Upgrade kontekstual**: `stores/upgradeModalStore.js` + `components/ui/UpgradeModal.jsx` (dipasang di layout dashboard & kasir). Dipicu dari kasir (tombol DIGITAL kini AKTIF untuk Free dan membuka modal, sebelumnya `disabled` sehingga tidak pernah terlihat; juga untuk 422 `plan_required`), laporan (tombol PDF/Excel terkunci, juga 403), dan banner kuota AI habis. Harga dibaca dari `PLANS`. Kasir (bukan admin) diarahkan menghubungi pemilik toko.
- **Panel AI desktop** bisa disembunyikan (tombol `›`, tab "AI ASSISTANT" di tepi kanan). Pilihan diingat (`kasirai_ai_panel`); default terbuka hanya di `/dashboard`. Teks banner kuota yang salah ("AI tak terbatas") dibetulkan, tombol tutup panel mobile yang kosong diberi ikon.
- **Navbar** diratakan: judul halaman, nama, peran, paket tidak lagi diulang (ada di judul halaman & kartu akun sidebar). Tersisa menu/logo (mobile), tombol "Upgrade ke Pro" (khusus admin paket Free), dan Keluar.
- **Event GA4 funnel** lengkap: `register_start`, `register_success`, `product_created_first`, `shift_opened_first`, `order_paid_first`, `upgrade_view`, `upgrade_payment_success` (+ `upgrade_prompt_view`). Event "first" memakai `trackOnce` (penanda localStorage per browser, jadi perkiraan per perangkat).
- Diuji end-to-end di lokal dengan SQLite sementara (tanpa Midtrans): login, checklist 0/4 → 3/4 setelah transaksi tunai, modal upgrade dari kasir & laporan, panel AI tersimpan lintas halaman. Backend: 346 test lulus.

---

## 4 Oktober 2026, Audit desain: P2 design system (issue #10)

- **Token warna satu sumber** di `src/app/globals.css` (`:root`, triplet `--x-rgb` + versi penuh `--ink`, `--yellow`, `--success`, `--danger`, `--warning`, `--info`, `--accent`); `tailwind.config.js` membacanya dengan `rgb(var(--x-rgb) / <alpha-value>)` sehingga `bg-brand-black/50` tetap jalan. Token semantik baru: `success`, `danger`, `warning`, `info`, `accent`, `text-ink-muted`.
- **Hex tertanam turun 464 -> ~138** lewat codemod mekanis (222 string shadow, 35 class arbitrary, 77 style-object, 87 warna di CSS). Sisa hex sengaja dibiarkan: grafik Recharts, logo SVG, HTML struk cetak (konteks tanpa CSS variable), putih murni.
- **Komponen bersatu**: `NeoButton` (varian `cta`, `inverse`, `primary`, `secondary`, `dark`, `outlineLight`, `ghost`, `danger`; ukuran sm-xl; `loading`; fokus keyboard; helper `neoButtonClass()` untuk `<Link>`) dan `NeoCard` (varian default/highlight/dark, ukuran md/lg). **Kartu kini bersudut tegas** (sebelumnya `rounded-md` di dashboard, tegas di landing). Dipakai di landing (hero, navbar, harga, CTA, fitur, masalah), modal upgrade, checklist, navbar aplikasi. `NeoBadge` memakai token semantik (nama lama green/red/blue/orange tetap alias).
- **Skala tipografi**: `text-display`, `text-h1..h4`, `text-body`, `text-small`, `text-caption` (responsif lewat `clamp`). Dipakai di judul landing dan judul halaman aplikasi. `font-mono` di landing dibatasi untuk angka/harga/kode (label & chip pindah ke Space Grotesk).
- Kartu Wawasan KasirAI mengikuti gaya neobrutal. **Dokumentasi**: `frontend/DESIGN_SYSTEM.md` (aturan warna termasuk aturan pemakaian kuning, tipografi, komponen, spasi, ikon) dan katalog hidup `/dev/design-system` (khusus developer, di balik PIN).
- Diuji: build sukses; landing, dashboard, dan katalog dicek di browser (stack lokal SQLite).
- **Temuan di luar issue** (PIN Developer Portal yang tertulis di kode): **sudah diperbaiki**, lihat bagian "Gerbang Developer Portal" di bawah.

---

## 4 Oktober 2026, Gerbang Developer Portal dipindah ke server (hapus PIN)

- **Masalah**: `/dev/*` dijaga PIN di sisi browser (`NEXT_PUBLIC_DEV_PIN ?? "kasiradev2025"`) atau daftar email; variabel `NEXT_PUBLIC_*` terbundel ke JavaScript browser dan nilai cadangannya ada di repo publik, jadi siapa pun bisa membuka halaman portal. (Data tetap aman: semua endpoint API `/api/dev/*` sudah dikunci `role:developer`.)
- **Perbaikan**: PIN, `DEV_EMAIL`, dan `sessionStorage dev_verified` dihapus total. `src/middleware.js` kini memverifikasi peran ke backend (`GET /api/me` dengan token dari cookie) untuk setiap permintaan `/dev/*`; hanya `role === "developer"` dan akun aktif yang lolos. Gagal verifikasi, backend tidak menjawab, atau timeout 8 detik: dialihkan ke `/dashboard` (fail closed). `dev/layout.jsx` tinggal lapis kedua (alihkan kalau user termuat tapi bukan developer, muat ulang user kalau kosong).
- **Test**: `DevRoutesAccessTest` (5 test): tamu 401, admin/kasir/user 403, developer 200, developer nonaktif 403, dan kontrak `/me` (`data.role`, `data.is_active`) yang dipakai gerbang frontend. Total 351 test lulus.
- Diuji di lokal: tanpa login ke /login, token palsu dan admin ke /dashboard, developer 200 tanpa PIN, backend mati ditolak, login developer di browser langsung masuk portal.
- **TODO owner**: hapus env `NEXT_PUBLIC_DEV_PIN` di Vercel kalau ada (sudah tidak dipakai). Satu hal yang berubah: akun `donojomi@gmail.com` tidak lagi otomatis lolos lewat email; akun itu harus benar-benar berperan `developer` di database.

### Satu-satunya developer = donojomi@gmail.com
- Email resmi di `backend/config/kasirai.php` (env `DEVELOPER_EMAIL`, default donojomi@gmail.com). Helper `User::developerEmail()` / `isDeveloperEmail()`.
- Middleware `single.developer` (di grup `auth:sanctum`): akun berperan developer dengan email lain ditolak 403 di semua endpoint.
- `UserController` (store/update/patchRole) menolak memberi peran developer ke email lain (422); akun resmi tidak bisa diturunkan/dinonaktifkan/diganti emailnya.
- `UserSeeder` tidak lagi menulis sandi `developer123` dan tidak mereset sandi akun yang sudah ada (sandi baru dari env `DEVELOPER_SEED_PASSWORD` atau acak).
- Command `php artisan kasirai:developer-audit` mendaftar akun developer dan menandai yang tidak sah.
- Test: `SingleDeveloperTest` (361 test lulus).
- **TODO owner**: pastikan akun donojomi@gmail.com berperan `developer` di DB production; ganti sandi lewat Lupa Password (sandi lama `developer123` pernah ada di repo publik); jalankan `kasirai:developer-audit` di production; hapus env `NEXT_PUBLIC_DEV_PIN` di Vercel.

## 4 Oktober 2026, P3 polish (issue #10)
- **Keputusan nama merek: KasirAI** (domain tetap sikasirai.com). Di kode aplikasi sudah konsisten; "SiKasirAI" hanya ada di `video/` dan kini diganti (komposisi `KasirAIDemo`, output `kasirai-demo*.mp4`). **TODO**: suara narasi video masih menyebut "Si Kasir A I"; rekam ulang narasi lalu render ulang sebelum mengganti video di landing.
- **Fokus keyboard**: aturan `:focus-visible` global di `globals.css` (garis luar hitam, kuning di latar gelap; input tidak lagi hanya berganti border kuning).
- **Landing**: audit 360/390/768px, tidak ada scroll horizontal; target sentuh link footer diperbesar. Gambar produk di kasir & produk di-lazy-load.
- **Audit mobile kasir & dashboard (390px, stack lokal SQLite)**: tidak ada overflow horizontal di dashboard, kasir, produk, order; drawer menu dan keranjang berfungsi. Diperbaiki: kartu produk kasir lebih pendek di ponsel (3:2) dan teksnya diperbesar (8-11px jadi 10-12px, kontras stok dinaikkan), tombol menu/Keluar/Upgrade di topbar minimal 40-44px, tombol Keluar diberi aria-label.
- **Belum**: ukur LCP dengan Lighthouse di production; tombol sekunder di topbar kasir (31px) dan chip filter (35px) masih di bawah 40px.
- **Temuan terpisah (bukan bagian P3)**: form login tanpa JS yang belum ter-hydrate mengirim email+password sebagai query string (GET). Perlu `method="post"` atau `noValidate` + guard supaya kredensial tidak masuk URL/riwayat browser.

## 4 Oktober 2026, Penurunan paket otomatis saat langganan berakhir
- **Masalah**: `subscriptions.expires_at` terisi saat bayar tapi tidak pernah dicek, jadi Pro/Enterprise tetap aktif selamanya.
- **Perbaikan**: `php artisan subscriptions:expire` (`app/Console/Commands/ExpireSubscriptions.php`). Langganan `active` yang lewat `expires_at` + masa tenggang ditandai `expired`; kalau pemilik tak punya langganan aktif lain, `subscription_plan` pemilik dan semua user se-tenant kembali `free` (kalau ada langganan lain yang masih berlaku, mengikuti paket itu). Opsi `--dry-run`. Aman diulang (idempoten).
- **Tidak menyentuh** akun dengan paket yang diberikan manual lewat panel developer (tanpa baris langganan), dan user `tenant_id` null tidak ikut menyinkron user lain.
- **Masa tenggang**: env `SUBSCRIPTION_GRACE_DAYS` (default 3 hari, `config/kasirai.php`).
- **Jadwal**: `routes/console.php` (tiap jam, `withoutOverlapping`); `entrypoint.sh` menjalankan `php artisan schedule:work &` di samping `queue:work`. Jadwal ini ikut mati-hidup bersama container Render.
- Test: `ExpireSubscriptionsTest` (9 test); total 370 lulus.
- **Belum / catatan**: tidak ada email pengingat sebelum berakhir; perpanjangan memulai `expires_at` dari hari pembayaran (sisa hari langganan lama tidak ditambahkan); data di atas limit Free (mis. >50 produk) tetap tersimpan, hanya pembacaannya dibatasi.
- **TODO owner**: setelah deploy, cek log Render ada "Scheduler started", lalu jalankan `php artisan subscriptions:expire --dry-run` di Shell Render untuk melihat langganan lama yang kedaluwarsa SEBELUM benar-benar diturunkan.

## 4 Oktober 2026, Email kontak dan pengingat langganan
- **Footer/kontak**: email kontak publik diganti ke `sikasirai0@gmail.com` di satu tempat (`frontend/src/lib/contact.js`), otomatis berlaku di footer, Kebijakan Privasi, dan Syarat & Ketentuan.
- **Pengingat langganan**: `php artisan subscriptions:remind [--dry-run]` (`app/Console/Commands/RemindSubscriptions.php`), dijadwalkan harian 02:00 UTC (09:00 WIB). Email (`SubscriptionReminderMail`, antrean) dikirim saat sisa 7, 3, dan 1 hari, plus sekali saat sudah berakhir (masa tenggang). Kolom baru `subscriptions.last_reminder_days` mencegah email ganda; tidak mengirim ke akun nonaktif atau setelah tenggang lewat. Tahap diatur env `SUBSCRIPTION_REMINDER_DAYS`.
- **Pengirim**: tetap `MAIL_FROM_ADDRESS` (Resend, noreply@sikasirai.com). `sikasirai0@gmail.com` dipasang sebagai **Reply-To** (env `SUPPORT_EMAIL`) dan tertulis di isi email, supaya balasan pelanggan masuk ke sana. Gmail TIDAK dipakai sebagai pengirim: tidak bisa diverifikasi di Resend dan SMTP keluar diblokir di Render.
- Test: `RemindSubscriptionsTest` (9 test); total 379 lulus.
- **TODO owner**: pastikan kotak masuk sikasirai0@gmail.com benar-benar dipantau; pastikan `MAIL_MAILER=resend` dan `RESEND_API_KEY` terisi di Render; setelah deploy jalankan `php artisan subscriptions:remind --dry-run` untuk melihat siapa yang akan menerima email.

## 29 Oktober 2026, Hero "Satu Konter, Tiga Perangkat" (issue #22)
- **Bug Safari iOS**: perangkat hero saling tembus (dulu alas kuning memotong iPad, setelah PR #21 HP dan tablet "menyatu"). Akar masalah: semua lapisan dalam satu konteks `preserve-3d`, sehingga urutan ditentukan kedalaman 3D, bukan z-index. **Perbaikan**: tidak ada `preserve-3d` lintas perangkat; tiap perangkat memakai `perspective()` sendiri dan dirender datar ke panggung. Tambalan `translateZ` dari PR #21 dihapus.
- **Konsep baru**: mesin POS layar ganda (tengah, Mode Kasir + layar pelanggan), tablet di stand (kiri belakang, daftar Pesanan; disembunyikan di <640px), HP pemilik (kanan depan, Laporan). Perangkat digambar CSS, generik tanpa merek (foto referensi owner tidak dipakai di situs karena hak cipta/merek).
- **Animasi**: satu alur transaksi berulang (`hero/demoFlow.js`): tambah item → bayar QRIS + cap LUNAS → toast "Struk terkirim ke WhatsApp" + garis aliran POS→HP → pesanan #025 masuk di tablet dan laporan bertambah. Panggung goyang pelan + tilt kursor (desktop) + parallax scroll. Hanya transform/opacity, tanpa filter pada elemen bergerak. Loop dijeda saat hero di luar layar atau tab tersembunyi; `prefers-reduced-motion` = langkah terakhir statis.
- **File**: `hero/DeviceStage.jsx` (ditulis ulang), `hero/devices/{PosTerminal,StandTablet,Phone}.jsx`, `hero/{OrdersScreen,CustomerScreen}.jsx` (baru), `KasirScreen`/`LaporanScreen` menerima `step`. Token material perangkat `--device-*` di `globals.css`; keyframes lama (`hero-tab-in`, `hero-phone-in`, `hero-block-in`, `hero-float-*`) dihapus.
- **Kartu "Aktivitas Toko"** (`hero/LiveTicker.jsx`) menggantikan chip label perangkat: menceritakan langkah yang sedang tampil (tambah item, lunas QRIS, struk WA, laporan) + bar progres, ditandai "SIMULASI". Di atas meja kuning (≥640px), di bawah panggung di HP.
- **Juga**: subjudul hero memakai pesan "jalan di perangkat yang sudah kamu punya"; ekor huruf "yang" di headline tidak lagi tertutup sorotan kuning saat baris patah.
- **Diuji**: build lulus; screenshot Edge headless 1440/768 dan iframe 390/414 tanpa scroll horizontal; urutan langkah diverifikasi lewat DevTools Protocol (2 → 3 → 5 item, LUNAS, toast). Catatan: Edge headless di mesin ini melapor `prefers-reduced-motion: reduce`, jadi uji loop memakai emulasi `no-preference`.
- **Belum**: verifikasi di iPhone XR Safari nyata dan Lighthouse mobile di preview Vercel (kriteria issue #22). Pertanyaan owner di issue #22 bagian 8 belum dijawab (default: tanpa klaim hardware, tablet menampilkan Pesanan).

## 8 Desember 2026, Ikon lihat/sembunyikan password (issue #25, PR #26)

- Login dan register punya tombol mata di field password (autocapitalize/autocorrect dimatikan, fokus tetap di input saat ikon diketuk).
- Belum: forgot-password, profile, dan users; `<label>` auth belum terhubung ke input (`htmlFor`/`id`).

## 8 Desember 2026, Soft brutalism + tema gelap "hutan & emas" (PR #24)

- **Rounded**: token `--radius-sm/--radius/--radius-lg/--radius-xl` (6/10/14/20 px) + `rounded-neo-*`; `rounded-md` = 10 px. Aturan `@layer base` di `globals.css` membulatkan semua elemen ber-`border`/`border-2/3/4` otomatis (class `rounded-*` tetap menang, `rounded-none` untuk sudut tegas). Border satu sisi (navbar dashboard, sidebar) tidak ikut.
- **Palet 60/30/10**: latar `#0F2A24`, permukaan `#173B32`, aksen emas `#D8C28A`, teks `#F2EEE3`, redup/garis `#8FA39B`, latar terdalam `#081E19`, bayangan `--shadow` `#030C0A`. Warna semantik diterangkan (success `#4ADE80`, danger `#EF4444`, warning `#FB923C`, info `#60A5FA`).
- **Cara kerjanya (tanpa mengganti ratusan class)**: nama lama dipertahankan, perannya diatur per properti di `tailwind.config.js`: `bg-white` = permukaan, `text-brand-black` = teks krem, `text-white` = `--on-dark` (krem), `border-brand-black` = garis sage, `bg-brand-black` = latar terdalam, `brand-yellow` = emas. Alias untuk kode baru: `brand-bg/surface/text/muted/deep/primary`. Palet Tailwind berwarna **dibalik** (50↔950 dst.) supaya kotak info lama (`bg-red-50 text-red-700`) jadi tint gelap. Teks di atas aksen terang (`bg-brand-yellow`, `bg-success`, `bg-warning`, `bg-info`) otomatis gelap lewat aturan di akhir `globals.css`. Input tanpa `bg-*` memakai warna latar; `color-scheme: dark`.
- Tombol: semua bayangan pakai `--shadow` (tidak ada lagi bayangan emas di tombol); varian `cta` berlatar emas. Navbar landing & meja hero pakai permukaan, bukan emas, agar aksen tetap ±10%.
- **Diuji**: preview Vercel (landing, login, harga), hasil compile Tailwind per class. `next build` lokal kehabisan RAM (OOM) di tahap generate halaman statis; build Vercel lulus.
- **Catatan**: komponen `ProductShowcase.jsx` sudah dihapus lewat #38. Beberapa komentar kode masih menyebut "kuning".

## 8 Desember 2026, Titik hero & tema terang sage khusus kasir (PR #28, issue #30 PR #33)

- **Hero**: `.hero-dots` jadi sage transparan, hanya di sisi kanan (area perangkat), memudar sebelum teks; disembunyikan di bawah `lg`.
- **Kasir**: `.theme-kasir` (dipasang di `app/kasir/layout.jsx` dengan `display: contents`) meng-override token: latar sage `#E4ECE7`, kartu/panel putih, teks `#0F2A24`, garis `#5E7A70`, bayangan `#0F2A24`, warna semantik versi gelap (success `#059669` dst.). Plugin Tailwind `kasirLightPalette` mengembalikan palet asli (tidak dibalik) di dalam `.theme-kasir`. Variabel turunan (`--bg`, `--surface`, ...) wajib dideklarasi ulang karena dihitung di `:root`.
- Ilustrasi layar kasir di hero (`KasirScreen.jsx`) ikut `.theme-kasir` (issue #30). Teks di atas `bg-info`/`bg-accent` solid di kasir diputihkan (hasil review #33).
- Badge di `kasir/page.jsx` masih memakai class mentah (`green-*`, `red-*`), bukan token semantik.
- **Belum diuji visual**: halaman `/kasir` asli (butuh login; preview Vercel gagal login karena CORS). Owner sudah cek lokal sebelum merge #28.

## 8 Desember 2026, Ikon & gambar share baru (issue #29, PR #35)

- `apple-icon.png` 180×180, `favicon.ico` 16/32/48, `opengraph-image.png` 1200×630 (120 KB, sebelumnya 5 MB) dengan palet hutan & emas. Dibuat via canvas di browser dengan font situs.
- Ikon PWA `public/web-app-manifest-192/512` (maskable) ikut diganti (hasil review #35).

## 8 Desember 2026, Catatan lingkungan dev (issue #31)

- **`backend/.env` di laptop owner mengarah ke TiDB Cloud `kasirai-db` (production)**, bukan DB lokal, plus key Midtrans production. Jangan `migrate`/`db:seed`/`tinker` tulis data, jangan selesaikan transaksi saat cek tampilan. CLAUDE.md lokal sudah diperbarui (file itu di `.gitignore`).
- Keputusan owner yang terbuka: pisahkan `.env` dev ke MySQL lokal + Midtrans sandbox.

## 8 Desember 2026, QRIS manual toko (issue #27)

- Menu "QRIS Toko" (`/qris`, admin & developer) untuk unggah/ganti/hapus foto QRIS; kolom `tenants.qris_image`.
- Tombol "QRIS TOKO" di kasir untuk semua paket, konfirmasi manual, tercatat `payment_method = qris`.
- Test: `tests/Feature/QrisManualTest.php`.
- Migration jalan otomatis saat deploy (`entrypoint.sh`).

## 12 Desember 2026, Logo hijau baru + rencana kasir offline

- **Logo baru**: ubin hijau hutan (gradasi `#2A5E4F` → `#0F2A24`) bergaris emas, huruf K emas, kilau bintang (isyarat AI). Menggantikan ubin emas berisi K gelap. Diterapkan di `LogoMark.jsx` (id gradien unik via `useId`), `app/icon.svg`, `favicon.ico` (16/32/48), `apple-icon.png` (full-bleed), logo di `opengraph-image.png`.
- **Ikon PWA**: file lama `web-app-manifest-192x192/512x512.png` dihapus, diganti `web-app-manifest-{any,maskable}-{192,512}.png` (nama baru supaya Chrome/Android memperbarui ikon PWA terpasang). `manifest.js` kini punya `id: "/"` dan ikon `any` + `maskable` terpisah. Prefix `web-app-manifest` sudah ada di matcher middleware.
- Geometri logo harus sama di semua file di atas; kalau logo diubah, render ulang semuanya.
- `public/logo/logo-icon.png` & `logo-primary.png` (kuning terang versi lama) tidak dirujuk di kode; dibiarkan.
- **Rencana offline**: `docs/offline-pwa-plan.md` (Tahap 1: kasir offline via PWA + Dexie + endpoint sync idempoten). Belum dikerjakan; ada 4 keputusan owner di bagian 5. Temuan: `Order::generateOrderNumber()` (`count()+1`) rawan nomor kembar, perlu diperbaiki sebelum sync batch.

## 12 Desember 2026, Backend sync kasir offline (PR 1 dari rencana offline)

- Keputusan owner (ikut rekomendasi): stok kurang saat sync tetap diterima + ditandai; batas offline 3 hari; shift wajib dibuka saat online; format nomor order baru `ORD-YYYYMMDD-XXXXXX` (6 karakter acak Crockford base32, nomor lama tetap valid).
- Migration `2026_12_12_000001_add_offline_sync_columns_to_orders_table`: `orders.client_uuid` (unique), `source` (online/offline), `device_created_at`, `sync_flags` (json). Jalan otomatis saat deploy.
- `POST /api/sync/orders` (`SyncController` + `OfflineOrderSyncService`), role admin/kasir/developer yang punya toko, maks 50 order per batch, hanya `cash`/`qris`. Hasil per order: `created` / `duplicate` / `rejected`.
- Flag konflik: `stock_negative`, `price_changed`, `product_inactive`, `clock_skew` (jam perangkat > 5 menit ke depan atau > 30 hari lalu, pakai jam server), `late_sync` (> 3 hari), `no_shift`, `shift_closed`, `shift_reassigned`.
- `created_at` & `paid_at` order offline = jam transaksi di perangkat, supaya laporan harian benar.
- `Order::generateOrderNumber()` tidak lagi `count()+1` (rawan kembar).
- Test: `tests/Feature/OfflineSyncTest.php` (19 test). Seluruh suite 402 test lolos.
- **Berikutnya (PR 2)**: `GET /api/sync/catalog` (produk/kategori/QRIS/shift + delta `since`). Lalu frontend Dexie + outbox.

## 12 Desember 2026, Frontend kasir offline (PWA) + katalog sync (PR 2 & 3 dari rencana offline)

- **Backend katalog**: `GET /api/sync/catalog` (produk aktif, kategori, QRIS, shift aktif, delta `?since=` + daftar id lengkap, limit paket). `GET /orders` mendukung `?source=offline` & `?flagged=1`; `formatOrder` memuat `source` & `sync_flags`. Test `OfflineCatalogTest`.
- **`created_offline`**: semua checkout tunai/QRIS toko kini lewat `POST /sync/orders` (online maupun offline). `source = offline` hanya kalau perangkat menandai order dibuat saat offline atau terkirim > 1 menit setelah dibuat.
- **Frontend**: Dexie (`src/lib/offline/db.js`), mesin sinkron (`src/lib/offline/sync.js`, dinyalakan di `kasir/layout.jsx`), status di `offlineStore`, indikator `components/kasir/OfflineIndicator.jsx` (daftar menunggu/ditolak, tombol sinkron). Grid kasir membaca produk dari IndexedDB; stok lokal dikurangi order yang belum terkirim. Midtrans & buka/tutup shift dinonaktifkan saat offline; tutup shift menunggu outbox kosong.
- **Service worker** `public/sw.js` (tulis sendiri, tanpa Serwist): cache `/kasir`, `_next/static`, gambar `/api/media`, font; navigasi lain offline → `public/offline.html`. Didaftarkan di `app/layout.jsx` (production saja). `sw.js` & `offline.html` masuk exclusion matcher `middleware.js`; header `no-cache` untuk `/sw.js` di `next.config.mjs`.
- **Login "Tetap masuk di perangkat ini"**: token di localStorage + cookie 30 hari (default tetap sessionStorage + cookie sesi). Semua akses token lewat `src/lib/session.js`. Dibutuhkan supaya kasir bisa membuka aplikasi lagi tanpa internet.
- Halaman Pesanan: badge "Offline" / "Perlu dicek", filter sumber, penjelasan flag di detail (`src/lib/offline/flags.js`).
- **Diuji E2E lokal** (backend dengan override env ke SQLite lokal, bukan TiDB): login diingat, transaksi online (nomor asli langsung di struk), backend dimatikan → transaksi offline (nomor `OFF-…`), frontend juga dimatikan → reload `/kasir` tetap terbuka via service worker, backend dinyalakan → order terkirim otomatis, stok & shift cocok. Seluruh suite backend 410 test lolos.
- **Temuan (SUDAH diperbaiki di PR #51, live 13 Des 2026)**: `config/app.php` `timezone` di-hardcode `UTC`, sementara jam shift diisi kasir dalam WIB. `ShiftController::current()` membandingkan jam UTC dengan jam WIB, jadi `within_window` bisa salah (kasir terblokir / lolos di jam yang salah). Mode offline memakai jam perangkat (benar). Perlu keputusan owner sebelum diubah (berdampak ke semua tanggal laporan).
- Belum: uji di HP Android & iPhone nyata (lewat browser / "Tambahkan ke layar utama").
- **Tahap 2 (aplikasi Android Capacitor + printer Bluetooth) DITUNDA (13 Des 2026, keputusan owner: belum perlu app).** Kodenya utuh di branch `feat/capacitor-android`, PR #52 dijadikan **draft**, jangan di-merge. APK belum pernah di-build/diuji di perangkat. Lanjutkan dari PR itu kalau nanti butuh printer Bluetooth atau rilis Play Store.

## 13 Desember 2026, Kasir offline LIVE di production

- **Sudah di-merge ke main & ter-deploy**: #48 (sync order offline), #55 (katalog offline), #47 (logo hijau + PWA), #50 (kasir offline PWA), #51 (jam shift WIB). Semua merge commit (bukan squash) supaya PR bertumpuk tidak konflik.
- **#49 ter-merge ke base yang salah**: base-nya `feat/offline-sync-backend` (PR bertumpuk), bukan main, jadi isinya tidak sampai ke main. Diganti **#55** (`feat/offline-catalog` → main), isi sama. Pelajaran: sebelum merge PR bertumpuk, cek `baseRefName`, retarget ke main dulu.
- **Migration production**: `2026_12_12_000001_add_offline_sync_columns_to_orders_table` DONE di TiDB saat deploy Render #48 (dicek di log Render).
- **Konflik yang diselesaikan**: #47 vs penyeragaman merek #45 (logo hijau dipakai, nama tetap **SiKasirAI** di `manifest.js` & `LogoMark.jsx`); #50 vs redirect alias #53 di `next.config.mjs` (header no-cache `/sw.js` dan `redirects()` kasirai.vercel.app dipertahankan dua-duanya).
- **Fix di #50**: buka/tutup shift saat koneksi putus dulu menampilkan "Network Error" mentah axios (status `online` baru berubah setelah ada request gagal). Kini lewat `needsServer()` di `kasir/page.jsx`: error jaringan menandai kasir offline + pesan "Buka shift butuh internet...". `getErrorMessage()` juga mengganti error jaringan axios jadi "Tidak bisa terhubung ke server...". Buka shift tetap wajib online (keputusan rencana offline).
- **Catatan**: laporan owner "gagal checkout, coba lagi" saat offline terjadi karena production masih versi lama (PR offline belum di-merge), bukan bug mode offline.
- Dicek setelah deploy: `sikasirai.com/sw.js` 200 dengan `Cache-Control: no-cache`, `GET /api/sync/catalog` 401 tanpa token (benar). Request API **tanpa** header `Accept: application/json` membalas 500, bukan 401 (sudah begitu sebelumnya, juga di `/api/orders`; frontend selalu kirim header JSON jadi tidak berdampak).
- **Belum**: uji kasir offline di HP nyata (Android & iPhone) di production. PR #52 (Android) tetap draft (ditunda).

## 13 Desember 2026, SEO: logo lama di Google & redirect alias Vercel (PR #53)

- **Logo "K kuning" lama di hasil Google = cache Google**, bukan bug. `favicon.ico`, `icon.svg`, `<title>`, dan canonical di `sikasirai.com` sudah versi baru (dicek, hash favicon live = repo). Owner sudah kirim ulang sitemap (`https://sikasirai.com/sitemap.xml`) dan minta pengindeksan ulang beranda di Search Console. Tinggal tunggu crawl ulang (hari sampai minggu).
- Properti Search Console bertipe **Domain** (`sc-domain:sikasirai.com`): kirim sitemap wajib pakai URL lengkap, bukan `sitemap.xml` saja (ditolak "Alamat peta situs tidak valid").
- **Redirect `kasirai.vercel.app` → `sikasirai.com`** (PR #53, commit `62a7625`): `redirects()` di `frontend/next.config.mjs`, 308 permanen, path ikut, hanya host persis `kasirai.vercel.app` (preview Vercel lain tidak terpengaruh). Sebelumnya alias membalas 200 dengan konten penuh, sehingga Google mengindeks situs kedua ("Kebijakan Privasi | KasirAI - Vercel"). Sudah dites di production: 308 ke `sikasirai.com/kebijakan-privasi`, `sikasirai.com` tetap 200.
- Efek samping: user yang login lewat alias lama harus login ulang di `sikasirai.com` (cookie per domain).
- Belum: pantau di Search Console beberapa minggu ke depan, apakah favicon/judul "SiKasirAI" sudah tampil dan entri `kasirai.vercel.app` hilang dari indeks.

## 13 Desember 2026, Tombol −/+ rincian uang laci di mobile (PR #56)

- `DenominationCounter` (`frontend/src/app/kasir/page.jsx`), dipakai form **Buka Shift** (modal awal) & **Tutup Shift** (hitung uang fisik): tiap pecahan Rupiah kini punya tombol **−** dan **+** di layar < 640px (`sm:hidden`), supaya kasir tidak perlu mengetik angka. Kolom angka tetap bisa diketik (`inputMode="numeric"`); tombol − nonaktif saat 0. Desktop tidak berubah.
- Diuji di headless Chromium (halaman uji sementara, sudah dihapus): 375px tanpa scroll horizontal, total terhitung benar; 1024px tombol tersembunyi.
- Dibuat di branch `feat/shift-stepper-mobile` dari `main` (bukan dari `feat/capacitor-android`, supaya kode Android/offline tidak ikut). PR #56 di-merge (`1db18b4`), deploy Vercel Production sukses, **dikonfirmasi owner sudah tampil di production**.
- Catatan: perubahan yang sama juga ada di branch `feat/capacitor-android` (PR #52, draft); isinya identik, jadi tidak akan konflik saat PR itu digabung.

## 13 Desember 2026, Video demo landing diganti (motion "Meja Bu Sari")

- `DemoVideoModal.jsx` sekarang memutar `public/landing/sikasirai-3d.mp4` (80,5 detik, 1080p, 21 MB, subtitle dibakar) dengan poster `sikasirai-3d-poster.jpg`. Video Remotion lama dan poster SVG-nya dihapus.
- PR #60 di-merge (`f6b60ff`), deploy Vercel sukses, video baru bisa diakses di sikasirai.com. Belum ada catatan bahwa suara dan tampilannya sudah dicek ulang di HP.
- Sumber video (`video/sikasirai-3d/`, skill Lemo-Opuscar, bukan Remotion) dicadangkan di branch `chore/video-source-backup` (**belum di-merge**, repo publik). MP4, `out/`, `music/score.wav`, dan cache suara tidak ikut; master 42 MB hanya ada di laptop owner.
- Render ulang butuh library Lemo-Opuscar (`439b98a`) dan internet; **belum dicoba** dari salinan cadangan.
- Nama "SiKasirAI" di video ini disetujui owner, tidak perlu diganti.
- Narasi memakai edge-tts (suara Microsoft). Periksa syarat penggunaan Microsoft sebelum video dipakai untuk iklan berbayar.

## 27 Desember 2026, Desain ulang krem & espresso + tampilan HP ala aplikasi native (branch `feat/redesign-krem-espresso`)

- **Tema**: token `:root` di `globals.css` diganti (krem, espresso, karamel), nama token lama dipertahankan. Tema gelap, `.theme-kasir`, dan pembalikan palet Tailwind dihapus. Font Newsreader + Figtree. Aturan lengkap: `frontend/DESIGN_SYSTEM.md`.
- **Landing**: ditulis ulang (`components/landing/*`, gaya di `landing.css` di bawah `.lp`). Tautan, event analytics, FAQ, tabel paket, video demo tetap. `landing/hero/*` dan `motion.jsx` dihapus.
- **Kasir**: tata letak baru; logika checkout, shift, dan outbox offline tidak diubah. Metode bayar kini dipilih dulu, lalu satu tombol "Bayar". Produk tanpa foto memakai ilustrasi (`lib/productArt.js`, `public/images/pustaka/`), ikut di-cache `sw.js` (VERSION v2).
- **Mobile**: `components/mobile/*` (BottomSheet, PullToRefresh, SwipeRow, Fab, Toaster), `layout/BottomNav`, `layout/navItems.js`. `alert()` diganti `toast()`.
- **Ikon**: logo, favicon, apple-icon, ikon PWA (nama baru `web-app-manifest-krem-*`), opengraph-image.
- **Sudah diuji** (build produksi + API tiruan, Edge 390 px & 1440 px): landing, login, daftar, alur kasir sampai struk, daftar produk/kategori/pesanan/transaksi, laporan, pelanggan, profil, upgrade, QRIS.
- **Uji akhir** (build terakhir lolos 36/36, API tiruan): alur kasir sampai struk, dashboard (tarik segarkan, sheet menu, panel AI), landing 390 sampai 1920 px, form Tambah Produk/Kategori lewat FAB, daftar, laporan, profil, upgrade, QRIS, halaman masuk/daftar/lupa password/legal, ikon & manifest: lulus.
- **Ikut diperbaiki saat uji**: form Tambah Produk di HP (kolom SKU & tombol Auto keluar layar), tanda wajib isi dobel, angka forecast "Rp 1", hero di tablet mendatar.
- **Belum**: HP sungguhan & Safari/iOS; PHPUnit tidak dijalankan (backend tidak diubah). Di lebar sekitar 900 px judul hero sedikit menyentuh ilustrasi.
- **Berikutnya**: pemilih gambar dari pustaka saat tambah produk, lalu tombol "Buat gambar dengan AI" (cek dulu syarat komersial FLUX).

## 27 Desember 2026, logo baru "K struk" (branch `feat/logo-baru`)

- Logo dibuat ulang: huruf K, batangnya struk krem berujung sobek dan lengannya lengkung karamel, di ubin espresso.
- Diterapkan di `LogoMark.jsx` (semua halaman ikut), `icon.svg`, `favicon.ico`, `apple-icon.png`, `opengraph-image.png`, dan ikon PWA (nama baru `web-app-manifest-struk-*` agar Android memperbarui ikon terpasang).
- `public/logo/` kini berisi SVG + PNG siap pakai; menggantikan versi kuning "KasirAI" lama. Aturan pakai ada di `DESIGN_SYSTEM.md` bagian Logo.
- Belum: logo di video demo (`video/`) dan aplikasi Android (PR #52) masih versi lama.

## 27 Desember 2026, Pemilih gambar pustaka (branch `feat/pustaka-gambar`)

- PR #63 (desain krem & espresso) sudah di-merge dan tayang.
- **Kolom baru `art`** (string 40, nullable) di `products` dan `categories`: nama gambar pustaka, `null` = otomatis dari nama. Migration `2026_12_27_000001_*` berjalan otomatis saat backend deploy.
- **Urutan gambar**: foto unggahan → `art` produk → cocok nama produk → `art` kategori → cocok nama kategori → kardus (`lib/productArt.js`).
- **API**: `art` ada di products, categories, dan `sync/catalog`. Mengirim `art` (termasuk `null`) pada update produk menghapus foto lama; mengunggah foto mengosongkan `art`; tanpa field `art` tidak ada yang berubah.
- Ganti nama/gambar kategori menandai produknya berubah, supaya kasir offline ikut memperbarui.
- **UI**: `components/ui/ArtPicker.jsx` dipakai di form Produk, Kategori, dan "Kelola produk" di kasir.
- **Uji**: suite backend penuh 418 tes (417 lulus, 1 dilewati), termasuk `ProductArtTest`; uji layar dengan API tiruan lulus.
- **Berikutnya**: tombol "Buat gambar dengan AI" (Free 3 / Pro 30 / Enterprise 100 per bulan), cek dulu syarat komersial FLUX.

## 27 Desember 2026, Logo baru di video demo landing (branch `feat/video-logo-baru`)

- PR #64 (logo "K struk") dan #65 (pemilih gambar pustaka) sudah di-merge.
- `public/landing/sikasirai-3d.mp4` dan posternya memakai logo baru serta wordmark Newsreader, di tiga tempat: notifikasi HP, layar pembuka HP, dan kartu penutup. Narasi, musik, durasi (80,5 detik), dan adegan lain tidak berubah. Ukuran 25 MB (sebelumnya 21 MB).
- Hanya frame 475-714 dan 2145-2414 yang dirender ulang, lalu disambung ke master lama. Frame di tepi sambungan dibandingkan dengan video lama: PSNR 45-50 dB.
- Sumber video versi logo baru sudah dicadangkan di branch `chore/video-source-backup` (commit `1eee487`). `out/video.mp4` di laptop owner masih gambar logo lama, jangan di-mux ulang tanpa render.
- Belum: warna adegan video masih sage & emas, belum krem & espresso; cek putar di HP sungguhan.

## 27 Desember 2026, Bersih-bersih aset (branch `chore/bersih-aset`)

- PR #66 (logo baru di video demo) sudah di-merge dan tayang.
- Dihapus karena tidak dirujuk kode mana pun: 4 gambar referensi lama di `public/landing/`, `public/logo/opengraph image.png` (versi kuning), dan font Geist di `src/app/fonts/`. Total sekitar 11 MB. Bisa diambil lagi dari riwayat git.

## 27 Desember 2026, Peringatan otomatis saat server Render kena limit (branch `feat/peringatan-limit-server`)

- **Backend ditangguhkan Render sejak 27 Des 2026 15:57 WIB** ("Free Tier Usage Exceeded"). Jatah gratis dihitung per workspace dan dipakai bersama service lain, jadi perkiraan aktif lagi awal Januari 2027.
- `GET /api/status-server` (Next.js) memanggil `/up` backend dan membaca header `x-render-routing: suspend`. Harus lewat server karena balasan Render saat limit tanpa CORS. Dikecualikan dari matcher `middleware.js`; cache CDN 1 menit.
- `components/layout/ServerLimitNotice.jsx` tampil di landing, login, daftar, lupa password. Dicek ulang tiap 2 menit dan saat tab dibuka lagi; hilang sendiri begitu server menjawab. Cold start/timeout (`unknown`) tidak memunculkan peringatan.
- Login: tulisan "Server cloud siap" kini hanya muncul kalau server benar-benar menjawab (sebelumnya juga muncul saat gagal).
- Diuji di browser headless dengan backend tiruan (limit, error, pulih; 390 px & 1440 px).
- **Setelah server aktif lagi**: PR #65 di-merge sesudah backend ditangguhkan, jadi pastikan deploy backend terbaru dan migration kolom `art` benar-benar jalan.

## 27 Desember 2026, Persiapan penggantian APP_KEY (branch `fix/rotasi-app-key`)

- `render.yaml`: `APP_KEY` kini `sync: false` (diisi di dashboard), ditambah `APP_PREVIOUS_KEYS` untuk masa peralihan.
- Command `tenants:reencrypt-keys` (`--dry-run` tersedia) mengenkripsi ulang `tenants.midtrans_server_key`; dijalankan otomatis oleh `entrypoint.sh` selama `APP_PREVIOUS_KEYS` terisi. Diuji di `ReencryptTenantKeysTest`.
- **Belum**: penggantian kunci di production, menunggu backend aktif. Langkah: `backend/docs/ROTASI_APP_KEY.md`.
- Backend yang ter-deploy terakhir masih versi PR #51 (13 Des). Setelah service aktif, deploy `main` terbaru lalu cek migration `art`.

## 1 Januari 2027, Backend aktif lagi + optimasi (branch `perf/optimasi-backend`)

- Kuota Render reset, backend aktif lagi 08.04 WIB. `main` (PR #69) sudah di-deploy, migration kolom `art` DONE. `kostku-app` di-suspend.
- **Kuota**: UptimeRobot membuat backend hidup 24 jam (744 dari ±750 jam per bulan), jadi service gratis lain di workspace yang sama hampir tidak punya jatah.
- **Optimasi (belum di-deploy)**: OPcache + `docker/php.ini` dipakai di image, pool PHP-FPM 8 worker (`docker/fpm-pool.conf`), koneksi DB persisten (`DB_PERSISTENT`, default aktif di `entrypoint.sh`), gambar `/api/media` di-cache browser 1 tahun, layer Composer di Docker bisa dipakai ulang, query laporan penjualan berkurang 2, tutup shift tidak lagi memuat semua order.
- **Queue**: `retry_after` 90 → 330 (harus lebih besar dari timeout worker 300), worker otomatis hidup lagi kalau berhenti.
- **Seeder tidak lagi jalan tiap server start.** Untuk database baru: set env `RUN_SEEDER=true` sekali, lalu hapus.
- Suite backend 424 tes lulus. Image Docker belum di-build di lokal (Docker tidak terpasang), jadi cek log build Render saat deploy.

## 1 Januari 2027, Audit UI: dashboard, wawasan AI, landing (#134, #135, #136)

- **Live** lewat PR #143, #142, #144. Tanpa migration dan env baru.
- Dashboard: angka hari ini di paling atas, kartu stok yang berulang dihapus. Grafik selalu 7 hari WIB lewat `lastDays()`/`fillDays()` di `lib/utils.js`.
- Panel AI tertutup secara default. Halaman lain bisa membukanya dengan event `OPEN_AI_EVENT` (`lib/aiPanel.js`).
- Wawasan: tren dan persentase hanya kalau kedua minggu punya minimal `InsightService::MIN_ORDERS` (10) transaksi, dibandingkan sampai hari dan jam yang sama. Jawaban AI yang melanggar dibuang.
- Landing: kartu Free menyebut QRIS toko (manual), yang tidak termasuk hanya pembayaran otomatis Midtrans.
- Test: 3 test baru di `ForecastInsightTest`. Tampilan dicek dengan API tiruan, belum dengan akun toko asli.
- Sisa: #137 (kasir) dan #138 (kategori, produk, pelanggan, laporan). Foto produk bertulisan perlu diganti pemilik toko.
- SonarCloud di `main` gagal sejak sebelum PR ini (rating reliability dan security), belum ditangani.

## 1 Januari 2027, Perbaikan QA: #76, #81, #83, #82, #89, #91, #95, #80

- Delapan PR bertumpuk (#110 sampai PR validasi produk), dasar `main`. **Merge berurutan setelah #107.** Belum ada yang di-merge.
- Isi: margin dari harga jual, filter stok menipis dari tautan, saran uang tunai, label kuota AI, detail Midtrans hanya untuk pembayaran digital, klaim paket yang belum ada dihapus, jumlah keranjang bisa diketik, validasi form produk berbahasa Indonesia.
- Suite backend 474 tes lulus, `npm run build` lulus. **Belum dicek di browser**, lihat "Cek manual" di tiap PR.

## 1 Januari 2027, Pesanan dan Transaksi digabung (#92, branch `feat/gabung-pesanan-transaksi`)

- Satu menu "Pesanan" (`/orders`): tabel dan detail memuat metode, status dan waktu bayar, plus batalkan transaksi digital. `/transactions` dialihkan ke `/orders`.
- `GET /orders` menerima `payment_method` dan `payment_status`. Satu order bisa punya beberapa transaksi: yang mewakili adalah yang lunas paling awal, kalau belum ada yang terbaru (`Transaction::scopeRepresentative`).
- Tabel menandai order dibayar 2x atau punya transaksi menunggu tertinggal, filter `payment_check`. Pencegahan bayar ganda: #139.
- Bertumpuk di atas #131, merge sesudahnya. 565 tes backend lulus, `npm run build` lulus. **Belum dicek di browser.**

## 1 Januari 2027, Uji modul dan isolasi antar toko (#102, branch `test/modul-isolasi`)

- `tests/Feature/IsolationMatrixTest.php`: semua route `/api` diuji peran dan isolasi dua toko. **Route baru wajib didaftarkan di `ROUTES` dan salah satu daftar ujinya**, kalau tidak tes penjaga gagal.
- `MidtransWebhookTest` dan `WhatsAppReceiptTest`: Midtrans dipalsukan lewat `tests/Support/StubsMidtrans.php`, Fonnte lewat `Http::fake`.
- Fix: menangguhkan akun dari portal developer sekarang ikut mencabut sesinya.
- Belum: langkah manual pemilik (cetak, kamera, pembayaran asli, WhatsApp, PWA, offline) di komentar issue #102.

## 1 Januari 2027, Keranjang kasir: urungkan hapus dan tombol 44 px (#137, branch `feat/kasir-urungkan`)

- Baris yang dihapus bisa diurungkan (posisi, jumlah, diskon). Batal sendiri setelah dibayar, disimpan, dikosongkan, atau ganti akun. Klik ganda hanya menghapus satu baris (`cartStore`, jeda 400 ms untuk baris yang bergeser). Tawaran urungkan melayang dan hilang setelah 8 detik.
- Tombol −, +, hapus 44 px; banner shift lupa ditutup jadi satu-satunya tombol "Tutup shift"; foto produk kotak bersudut bulat; ilustrasi baru rokok, kebutuhan rumah, paket bundling.
- `npm run build` lulus, logika keranjang dicek dengan skrip Node sementara. **Belum dicek di browser**, termasuk lebar 320 px.

## 1 Januari 2027, Istilah Indonesia dan badge (#138, branch `feat/istilah-badge`)

- `App\Support\TanggalToko`: `$tanggal->wib()->format()` menulis bulan dalam bahasa Indonesia. **Field yang dibaca `formatDateTime()` di frontend (tanggal pesanan, transaksi, pengguna) wajib `wibUntukParse()`** (tetap Inggris), kalau tidak halaman error.
- Kolom Slug dihapus, badge produk hanya saat bermasalah, ikon dan avatar Pelanggan, tab Laporan pil, "Pilih tanggal", "COGS" jadi "Modal" (termasuk PDF/Excel), tanggal shift offline.
- 588 tes backend lulus, `npm run build` lulus. **Belum dicek di browser.**
