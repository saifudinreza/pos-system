# Design System SiKasirAI

Gaya: **krem & espresso**. Latar krem hangat, permukaan putih gading, tombol espresso berbentuk pil,
karamel hanya untuk pilihan aktif. Garis tipis 1 px, tanpa bayangan offset. Judul serif, isi sans.
Di HP seluruh aplikasi berperilaku seperti aplikasi native (lihat bagian 4).
Katalog visual komponen ada di `/dev/design-system` (khusus developer).

## 1. Warna

Satu sumber: `:root` di `src/app/globals.css`. Tailwind membaca token yang sama lewat `tailwind.config.js`,
jadi `bg-brand-black/50` (opacity) tetap bekerja. Kasir, dashboard, dan landing memakai token yang sama.

| Peran | Hex | Variabel | Class Tailwind |
|---|---|---|---|
| Latar halaman | `#F5ECE2` | `--bg` | `bg-brand-cream` |
| Permukaan: kartu, input, sheet | `#FFFCF8` | `--surface` | `bg-white`, `bg-brand-surface` |
| Kotak lembut, hover | `#EADCCB` | `--sand` | `bg-brand-sand` |
| Teks, tombol utama, panel gelap | `#22140D` | `--text`, `--ink` | `text-brand-black`, `bg-brand-black` |
| Teks redup | `#735F51` | `--muted` | `text-brand-muted` |
| Garis | `#D8C4AE` | `--line` | `border-brand-black` |
| Teks di atas latar gelap | `#FFF6EC` | `--on-dark` | `text-white` |
| Aksen karamel: pilihan aktif | `#B87845` | `--yellow` | `bg-brand-yellow` |
| Tautan & total harga | `#8C5429` | `--rust` | `text-brand-rust` |
| Berhasil / bahaya / peringatan / info / aksen | `#55703A` / `#A53C24` / `#E0A048` / `#3A627A` / `#73547C` | `--success` dst. | `bg-success` dst. |

**Nama token lama dipertahankan** (`brand-yellow` = karamel, `border-brand-black` = garis halus) agar ratusan
class tidak perlu diganti. Untuk kode baru pakai nama perannya.

- Teks di atas karamel selalu espresso, jangan putih (kontras).
- Karamel jangan dipakai sebagai warna teks kecil di atas krem; pakai `text-brand-rust`.
- Jangan menulis hex di komponen, kecuali grafik Recharts, SVG logo, dan HTML struk cetak.
- `--shadow` sengaja transparan: style lama `4px 4px 0 var(--shadow)` jadi tidak terlihat. Kode baru pakai `shadow-lift`.

## 2. Tipografi

- **Newsreader** (serif, 500) otomatis untuk `h1`-`h3`; di elemen lain pakai `font-serif`.
- **Figtree** untuk semua teks lain. `font-mono` sekarang juga Figtree, dengan angka sejajar (tabular): pakai untuk harga.
- Judul halaman `text-h1`, judul section `text-3xl`/`text-2xl`. Tanpa huruf kapital semua untuk label.

## 3. Komponen dasar

| Komponen | Catatan |
|---|---|
| `ui/NeoButton` | `primary` (espresso), `secondary` (garis), `inverse` (karamel, latar gelap), `ghost`, `danger`. Untuk `<Link>`: `neoButtonClass()` |
| `ui/NeoCard`, `ui/NeoBadge` | Radius kartu 20 px, landing 28 px |
| `ui/NeoTable` | Tabel mulai `md`; di HP tiap baris jadi kartu. Kolom pertama = judul kartu, label `Aksi` = baris bawah. Memuat = skeleton |
| `ui/NeoModal` | Pembungkus `BottomSheet` |
| `ui/ProductArt` | Gambar produk: foto unggahan → ilustrasi dari nama → ilustrasi dari kategori → kardus. Pustaka: `lib/productArt.js` + `public/images/pustaka/` |

## 4. Pola mobile

| Pola | Komponen | Aturan |
|---|---|---|
| Bottom sheet + swipe to dismiss | `mobile/BottomSheet` | **Semua** dialog lewat ini. HP: naik dari bawah, tarik pegangan/judul untuk menutup. Desktop: dialog tengah. Fokus, Escape, dan kunci scroll sudah diurus |
| Bottom navigation | `layout/BottomNav` | Di bawah `lg`. Daftar menu tunggal di `layout/navItems.js`, dipakai juga Sidebar |
| Pull to refresh | `mobile/PullToRefresh` | Dashboard: memasang ulang halaman. Kasir: unduh katalog + status shift, keranjang tidak hilang |
| Geser untuk hapus | `mobile/SwipeRow` | Tombol hapus biasa tetap wajib ada |
| Tombol mengambang | `mobile/Fab` | Satu per halaman; di desktop aksi yang sama jadi tombol biasa |
| Pesan singkat | `toast()` dari `stores/toastStore` | Pengganti `alert()`. Bisa digeser untuk ditutup |
| Scroll snap | class `snap-row` | Kategori kasir, kartu statistik, kartu paket |
| Header lengket | `.filter-bar`, header layout | Hanya isi yang bergulir |
| Skeleton | class `skeleton` | Jangan pakai spinner untuk memuat halaman |

- Tinggi layar aplikasi: class `app-shell` (memakai `dvh`). Tepi layar: `pt-safe`, `pb-safe`.
- Elemen `position: fixed` di dalam halaman harus lewat portal, karena pembungkus tarik-untuk-segarkan memakai transform.
- Target sentuh minimal 44 px. Animasi menghormati `prefers-reduced-motion`.

## 5. Landing

Gaya ada di `components/landing/landing.css`, semuanya di bawah class `.lp`. Contoh pertanyaan AI hanya boleh
yang datanya benar-benar dikirim backend.

## 6. Menambah atau mengubah token

1. Ubah nilai di `:root` `src/app/globals.css`.
2. Token baru didaftarkan di `tailwind.config.js` memakai `rgb(var(--x-rgb) / <alpha-value>)`.
3. Perbarui tabel di atas dan `/dev/design-system`.

## Logo

Huruf K dari struk: batang krem berujung sobek, lengan lengkung karamel, di ubin espresso.

- Di kode selalu pakai `components/brand/LogoMark.jsx`, wordmark `SiKasirAI` dengan `font-serif`.
- File siap pakai di `public/logo/`: `logo-icon` (ubin), `logo-primary` (latar terang),
  `logo-primary-dark` (latar gelap, tanpa ubin), `logo-mono.svg` (satu warna: cetak, stempel, struk).
- Warna: ubin `#22140D`, struk `#FFF6EC`, lengan `#C98A55` (karamel logo, lebih terang dari `--yellow`
  supaya terbaca di 16 px). `#C98A55` khusus logo, jangan dipakai di UI.
- Beri ruang kosong minimal seperempat tinggi ubin; jangan diputar, digradasi, atau diberi bayangan.
