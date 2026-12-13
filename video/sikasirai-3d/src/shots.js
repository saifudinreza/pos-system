// Satu take untuk "Meja Bu Sari": [t, target (Vector3 | subjek), jarak, az, el, fov, offset?, {ease}?] dan guncangan [t, amp, decay].
// az 0 = kamera di sisi +z menghadap −z (cetakan kartu terbaca tegak); el dalam radian.
import { DUR } from './vo.js';
const R = { ease: 1 };
export const KEYS = [
  // 1 · kamera jatuh ke meja, mendarat saat nota menimbun Bu Sari
  [0.0, 'nota', 1.7, .35, 1.25, 36],
  [1.0, 'nota', .66, .3, .66, 36],
  [3.0, 'nota', .6, .22, .6, 36],
  [5.3, 'sari', .56, .18, .56, 36, null, R],
  // 2 · whip ikut lompatan ke kalkulator; antrean
  [6.0, 'calc', .68, -.08, .64, 36],
  [9.7, 'calc', .64, -.16, .68, 36, null, R],
  // 3 · naik ke rak stok (hampir top-down)
  [10.5, 'stok', .56, .05, 1.0, 36],
  [11.9, 'stok', .53, .08, 1.03, 36, null, R],
  // 4 · dorong ke buku kas
  [12.6, 'kas', .44, -.04, 1.02, 36],
  [14.0, 'kas', .42, -.08, 1.05, 36, null, R],
  // 5 · hening: lebar dan rendah, HP di kejauhan menyala
  [14.8, 'slump', .95, .55, .3, 34],
  [16.3, 'slump', .9, .45, .31, 34, null, R],
  // 6 · ikut di belakang Bu Sari yang melompat ke HP
  [16.9, 'sari', .58, -.55, .38, 36],
  [17.7, 'sari', .6, -.35, .45, 36],
  // 7 · logo SiKasirAI muncul
  [18.4, 'phone', .72, -.12, .8, 36],
  [21.0, 'phone', .7, -.04, .95, 36, null, R],
  // 8 · naik melihat rute ke tujuh stasiun
  [22.2, 'wide', 2.1, .05, 1.0, 36],
  [23.4, 'wide', 2.05, .04, 1.02, 36, null, R],
  // 9 · KASIR: rise ke layar HP
  [24.3, 'phoneTop', .66, .0, 1.08, 36],
  [27.5, 'phoneTop', .63, .03, 1.12, 36, null, R],
  // 10 · BAYAR: whip, QR naik, kubus lari ke HP, LUNAS
  [28.2, 'bayar', .6, -.1, .86, 36],
  [30.3, 'bayar', .56, -.05, .96, 36, null, R],
  [30.9, 'payMid', .95, -.12, .92, 36],
  [31.7, 'bayar', .56, -.06, .98, 36],
  [33.5, 'bayar', .55, -.03, 1.0, 36, null, R],
  // 11 · STRUK: ikuti amplop, lalu orbit ke printer
  [34.4, 'env', .62, -.2, .7, 36],
  [35.3, 'struk', .62, -.08, .92, 36],
  [36.3, 'struk', .6, .05, .95, 36],
  [37.3, 'printer', .5, .45, .55, 36],
  [39.5, 'printer', .5, .6, .52, 36, null, R],
  // 12 · OFFLINE
  [40.2, 'offline', .62, .04, .92, 36],
  [44.3, 'offline', .58, .0, .98, 36],
  [45.5, 'offline', .66, -.12, .9, 36, null, R],
  // 13 · LAPORAN: rise
  [46.2, 'laporan', .74, .0, .82, 36],
  [47.6, 'laporan', .7, .02, 1.04, 36],
  [51.5, 'laporan', .68, .05, 1.08, 36, null, R],
  // 14 · AI: macro glide
  [52.2, 'ai', .52, -.12, .9, 36],
  [55.2, 'ai', .5, -.04, 1.0, 36],
  [57.5, 'ai', .52, .08, .92, 36, null, R],
  // 15 · SHIFT
  [58.2, 'shift', .64, .12, .8, 36],
  [60.2, 'shift', .6, .02, .95, 36],
  [63.6, 'shift', .58, .06, 1.0, 36, null, R],
  // 16 · tarik mundur atas seluruh meja (signature), curtain call, judul
  [65.2, 'final', 2.1, .1, .95, 36],
  [67.5, 'final', 3.0, .04, 1.0, 36],
  [72.6, 'final', 3.05, .0, 1.02, 36, null, R],
  // 17 · dorong ke kartu judul: CTA terbaca besar, Bu Sari mendarat di sudutnya
  [74.4, 'title', 1.3, .0, .95, 36],
  [DUR, 'title', 1.2, -.05, .98, 36],
];
export const SHAKES = [[1.0, .003, 10], [11.0, .004, 9], [16.0, .002, 10], [18.0, .003, 9], [61.5, .004, 9], [72.25, .005, 8]];
