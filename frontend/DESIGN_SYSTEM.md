# Design System KasirAI

Bagian 1 sampai 7 berlaku untuk aplikasi (dashboard, kasir, login). Landing page punya aturan sendiri di bagian 8.

Gaya: **soft neobrutalism, tema gelap**. Border tebal, bayangan tanpa blur (hanya offset), sudut membulat (token radius),
warna solid. Katalog visual semua komponen ada di `/dev/design-system` (khusus developer).

> Hasil audit desain issue #10 (P2). Kalau menambah komponen atau warna baru, perbarui file ini
> dan halaman katalog.

## 1. Warna

Satu sumber: `src/app/globals.css` (`:root`). Tailwind membaca token yang sama lewat
`tailwind.config.js`, jadi `bg-brand-black/50` (opacity) tetap bekerja.

**Tema gelap "hutan & emas"**, komposisi **60% latar · 30% permukaan · 10% aksen**.

| Peran | Hex | CSS variable | Class Tailwind |
|---|---|---|---|
| Latar halaman (60%) | `#0F2A24` | `--bg` | `bg-brand-cream`, `bg-brand-bg` |
| Permukaan: kartu, input, sidebar, section alternatif (30%) | `#173B32` | `--surface` | `bg-white`, `bg-brand-gray`, `bg-brand-surface` |
| Aksen: CTA utama, penanda aktif (10%) | `#D8C28A` | `--yellow` | `bg-brand-yellow`, `bg-brand-primary` |
| Teks | `#F2EEE3` | `--text` | `text-brand-black`, `text-white`, `text-brand-text` |
| Teks redup & garis border | `#8FA39B` | `--muted`, `--line` | `text-ink-muted`, `border-brand-black`, `text-brand-muted` |
| Latar terdalam, bayangan offset, teks di atas aksen | `#081E19` | `--ink` | `bg-brand-black`, `shadow-neo` |
| `success` / `danger` / `warning` / `info` / `accent` | `#4ADE80` / `#EF4444` / `#FB923C` / `#60A5FA` / `#A78BFA` | `--success` dst. | `bg-success` dst. |

**Tema terang khusus kasir** (`.theme-kasir`, dipasang di `app/kasir/layout.jsx`): latar sage muda `#E4ECE7`,
kartu/panel putih, teks `#0F2A24`, redup/garis `#5E7A70`, bayangan `#0F2A24`, aksen emas tetap. Tujuannya foto
produk menonjol. Token di-override di selector itu (akhir `globals.css`), dan palet Tailwind berwarna
dikembalikan ke versi asli lewat plugin `kasirLightPalette` di `tailwind.config.js`.
`text-white` memakai token `--on-dark` (selalu krem) karena dipakai di atas latar gelap.

Catatan nama: token lama dipertahankan agar ratusan class tidak perlu diganti; perannya diatur per properti
di `tailwind.config.js` (`backgroundColor`, `borderColor`). Jadi `text-brand-black` = teks krem,
`border-brand-black` = garis sage, `bg-brand-black` = hijau terdalam, `bg-white` = permukaan.
Untuk kode baru pakai nama perannya (`bg-brand-surface`, `text-brand-text`, `text-brand-muted`, `bg-brand-primary`).
Teks di atas latar aksen terang (`bg-brand-yellow`, `bg-success`, `bg-warning`, `bg-info`) otomatis gelap
(aturan di akhir `globals.css`). Kuning bawaan Tailwind (`bg-yellow-100` dst.) tetap khusus status **pending**.

Aturan:
- **Jangan menulis hex** di komponen. Pakai class (`bg-success`) atau variabel CSS di style inline
  (`boxShadow: "4px 4px 0 var(--ink)"`). Jangan pakai palet bawaan Tailwind (`bg-green-100`, `text-red-600`).
- Pengecualian hex mentah: grafik Recharts, logo SVG, dan HTML struk cetak (konteks tanpa CSS variable).
- **Aturan aksen (emas, maks. ±10% layar):** aksen menandai "aksi utama" atau "sedang aktif". Jangan dipakai untuk dekorasi
  (kotak ikon, kartu biasa), jangan dipakai bersama tombol emas di atas latar emas (pakai tombol gelap),
  dan maksimal satu kata ber-highlight warna brand per section.
- Teks di atas latar tint (mis. `bg-success/15`) memakai teks krem; di atas aksen solid memakai teks gelap `--ink`.

## 2. Tipografi

| Class | Ukuran | Dipakai untuk |
|---|---|---|
| `text-display` | 36 sampai 54 px | Judul besar |
| `text-h1` | 24 sampai 32 px | Judul halaman aplikasi |
| `text-h2` | 32 sampai 48 px | Judul section |
| `text-h3` | 24 px | Judul kartu besar |
| `text-h4` | 18 px | Judul kartu kecil |
| `text-body` / `text-small` / `text-caption` | 16 / 14 / 12 px | Teks isi, pendukung, keterangan |

- **Space Grotesk** (`font-grotesk`) untuk judul, **Inter** untuk isi, **JetBrains Mono** (`font-mono`)
  **hanya untuk angka, harga, dan kode**. Label, chip, dan kalimat tidak memakai mono.
- Jangan pakai `text-4xl`/`text-5xl` untuk judul section; pakai token di atas (sudah responsif).
- Panjang baris teks isi maksimal sekitar 65 karakter.

## 3. Komponen

- **Tombol:** `components/ui/NeoButton.jsx`. Varian `cta` (utama, latar terang), `inverse` (utama, latar gelap),
  `primary` (aksi utama dalam aplikasi), `secondary`, `dark`, `outlineLight`, `ghost`, `danger`.
  Ukuran `sm | md | lg | xl`. Untuk `<Link>` pakai `neoButtonClass({ variant, size })`.
  **Satu tombol utama per layar.** `danger` hanya untuk aksi merusak.
- **Kartu:** `components/ui/NeoCard.jsx`. Varian `default | highlight | dark`, ukuran `md` (dashboard) dan `lg` (landing).
- **Badge:** `components/ui/NeoBadge.jsx`. Gunakan nama semantik (`success`, `danger`, `warning`, `info`).
- **Modal:** `NeoModal`; tawaran upgrade memakai `UpgradeModal` lewat `useUpgradeModalStore`.
- Fokus keyboard harus terlihat di semua elemen interaktif (`focus-visible:outline`); sudah bawaan `NeoButton`.

## 4. Spasi dan tata letak

- Skala 4 px (kelipatan `1` Tailwind = 4 px). Kartu dalam grid `gap-5` atau `gap-6`.
- Bayangan: `2px` (elemen kecil), `4px` (kartu), `8px` (modal / sorotan).
  Warna bayangan selalu `var(--shadow)` (`#030C0A`), termasuk tombol; jangan pakai bayangan emas di tombol.
  Tombol utama (`cta`/`primary`/`inverse`) berlatar emas.

## 5. Radius sudut

Token di `:root` `globals.css`, terdaftar di Tailwind sebagai `rounded-neo-*`.

| Class | Nilai | Dipakai untuk |
|---|---|---|
| `rounded-neo-sm` (= `rounded`) | 6 px | Badge, chip, elemen ber-`border` 1 px |
| `rounded-neo` (= `rounded-md`) | 10 px | Tombol, input, select, kotak kecil ber-border |
| `rounded-neo-lg` | 14 px | Kartu dashboard, tabel, modal |
| `rounded-neo-xl` | 20 px | Kartu landing (`NeoCard size="lg"`) |

- Elemen dengan `border`/`border-2`/`border-3`/`border-4` **otomatis** mendapat radius (aturan `@layer base`
  di `globals.css`); class `rounded-*` selalu menang. Pakai `rounded-none` kalau memang harus tegas.
- Border satu sisi (navbar, sidebar, pemisah) tidak dibulatkan.
- Container berisi header/footer berwarna wajib `overflow-hidden` agar latar anak tidak keluar dari sudut.

## 6. Ikon

- Hanya **Lucide React** (jangan tambah library ikon lain). `strokeWidth={2.5}` agar serasi dengan border tebal.
- Ukuran: 13 sampai 16 px di tombol kecil, 20 sampai 26 px di kotak ikon. Ikon dekoratif diberi `aria-hidden`.
- Kotak ikon hanya dipakai kalau ikon membawa makna; jangan mengulang judul di sebelahnya dengan chip label.

## 7. Menambah atau mengubah token

1. Ubah nilai di `:root` `src/app/globals.css` (triplet `--x-rgb` dan versi penuhnya).
2. Kalau token baru, daftarkan di `tailwind.config.js` (`colors`) memakai `rgb(var(--x-rgb) / <alpha-value>)`.
3. Tambahkan ke tabel di atas dan ke `/dev/design-system`.

## 8. Landing page

Bentuknya meniru **buku kas dan struk**: garis tipis, sudut tegas, angka rata kanan. Kode di `src/components/landing/`,
gaya bersama di `theme.js`, CSS di blok "Landing page" `globals.css`. Warna `lp-*` ada di `tailwind.config.js` dan
**hanya** dipakai landing dan `LandingFooter`; jangan campur dengan `brand-*`.

| Class | Hex | Dipakai untuk |
|---|---|---|
| `lp-forest` / `lp-night` | `#0F2A24` / `#081E19` | Latar gelap dan teks utama / footer |
| `lp-paper` / `lp-sage` | `#FFFFFF` / `#E4ECE7` | Latar terang / latar terang kedua, kolom Pro |
| `lp-sun` | `#F4C542` | Tombol utama, bagian Asisten AI, satu sorotan data |
| `lp-cream` / `lp-mist` | `#F2EEE3` / `#C9D6CF` | Teks utama / pendukung di latar gelap |
| `lp-body` | `#35524A` | Teks pendukung di latar terang |
| `lp-line` / `lp-line-dark` | `#C5D3CB` / `#5E7A70` | Garis di latar terang / gelap |
| `lp-leaf`, `lp-chat`, `lp-paid`, `lp-alert*` | | Grafik, gelembung WhatsApp, lunas, stok menipis dan garis merah buku kas |

Aturan:
- **Tanpa kartu.** Pisahkan isi dengan garis dan jarak. Tidak ada deretan kotak ikon + judul + teks.
- Sudut membulat (10 px) hanya untuk benda yang bisa ditekan. Bayangan hanya untuk struk di hero.
- Tidak ada label kecil di atas judul. Judul menyebut hal yang benar-benar dilakukan aplikasi.
- Fitur dibuktikan dengan contoh tampilannya. Angka contoh harus saling cocok dan ditandai sebagai contoh.
- Judul memakai Gabarito (`font-lp`, `headingClass`), isi Schibsted Grotesk, mono hanya di struk.
- Animasi hanya di struk (tercetak dan cap LUNAS). Section lain langsung tampil.
- Section yang punya anchor memakai `scroll-mt-20`.
