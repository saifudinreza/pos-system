// SiKasirAI · "Meja Bu Sari" — Tabletop App Flythrough. Satu take di atas mat kertas bertitik, meja kayu terang.
// Kiri meja: toko manual (nota, kalkulator, rak stok, buku kas) yang bikin Bu Sari kewalahan.
// HP di tengah menyala, Bu Sari melompat ke sana, dan tujuh kartu SiKasirAI di kanan bekerja satu per satu.
// Jam narasi ada di vo.js; setiap aksi di bawah ditempatkan di grid 120 BPM dan di kata-kata narasi.
import * as THREE from 'three';
import { card, pill, rbox } from './world.js';
import { makeMonster } from './voxel.js';
import * as K from './cards.js';
import { clamp, lerp, seg, ss, eo, ei, eio, back, hash, V, arc, pop, beatBounce, squash, hops, yawTo } from './anim.js';
import { VO, DUR as VDUR } from './vo.js';

export const DUR = VDUR;
export const END = { credit: VDUR + 10 };   // tanpa sign-off
export { VO };
const C = K.COL, TOP = .005, PH = .009, YAX = V(0, 1, 0);
export const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,:?!·−–+×✓#/()Rp';

// ── jam film (detik; bar = 2 s, beat = 0.5 s) ──
export const T = {
  rain: [0.25, 1.0], buried: 1.0, dig: 3.0,
  toCalc: [5.5, 6.0], keys: [6.5, 9.5], err: 8.5,
  toStok: [10.0, 10.5], habis: 11.0,
  toKas: [12.0, 12.5], selisih: 12.75,
  slump: 14.0, ding: 16.0, look: 16.2, toPhone: [[16.5, 16.95], [17.05, 17.5], [17.55, 18.0]], splash: 18.0,
  route: [22.0, 23.2], kasirUI: 23.6,
  tap1: 24.6, cup: [24.75, 25.25], tap2: 25.75, total: [26.0, 26.6], payBtn: 27.0,
  hops: [[27.6, 28.1], [33.6, 34.1], [39.6, 40.1], [45.6, 46.1], [51.6, 52.1], [57.6, 58.1]],
  qris: 29.5, qrRise: [29.75, 30.5], payRun: [30.6, 31.4], lunas: 31.5, qrDown: 33.2,
  envFly: [34.2, 35.0], taps: [35.05, 35.25], banner: 35.75, receipt: 36.25, print: [36.6, 38.4],
  off: 40.4, orders: [41.25, 41.75, 42.25], sync: 44.5, syncRun: [44.75, 45.75],
  bars: [47.0, 48.0], nums: [48.0, 49.0], pdf: 50.0, xls: 50.25,
  ask: [52.6, 54.1], answer: [54.6, 55.6], trophy: 55.75, star: 56.0,
  swap: [59.75, 60.25], lock: 61.5,
  tidy: 65.0, run: [65.4, 67.2], curtain: 68.75, title: 72.0, leap: [72.75, 73.6],
};
const STATION_T = [24.0, 28.0, 34.0, 40.0, 46.0, 52.0, 58.0];

// ── meja ──
export const MAT = [3.84, 2.04];
export const CARDS = {
  nota: { c: V(-1.36, 0, .20), w: .36, h: .30, yaw: .14 },
  calc: { c: V(-1.00, 0, -.30), w: .28, h: .38, yaw: -.10 },
  stok: { c: V(-.66, 0, .26), w: .34, h: .28, yaw: .06 },
  kas: { c: V(-.40, 0, -.32), w: .30, h: .30, yaw: -.05 },
  phone: { c: V(.0, 0, .08), w: .30, h: .56, yaw: -.04 },
  bayar: { c: V(.42, 0, -.38), w: .34, h: .30, yaw: .05 },
  struk: { c: V(.50, 0, .32), w: .24, h: .40, yaw: -.06 },
  offline: { c: V(.90, 0, -.34), w: .34, h: .28, yaw: -.04 },
  laporan: { c: V(1.12, 0, .26), w: .44, h: .32, yaw: .04 },
  ai: { c: V(1.40, 0, -.32), w: .32, h: .30, yaw: -.06 },
  shift: { c: V(1.66, 0, .22), w: .30, h: .28, yaw: .05 },
};
export const at = (n, u, v, y = TOP) => { const d = CARDS[n]; return V(u / 1000 - d.w / 2, y, v / 1000 - d.h / 2).applyAxisAngle(YAX, d.yaw).add(d.c); };
const ORDER = ['phone', 'bayar', 'struk', 'offline', 'laporan', 'ai', 'shift'];
const spot = n => at(n, -38, CARDS[n].h * 1000 - 50, 0);   // tempat Bu Sari berdiri di tiap stasiun: kiri depan kartu, di atas kertas

// ── pixel art ──
const toArt = (rows, pal) => { const cells = []; rows.forEach((r, j) => [...r].forEach((ch, i) => { if (ch !== '.') cells.push([i, j, pal[ch]]); })); return { w: rows[0].length, h: rows.length, cells }; };
const SARI = ['....HHHHHH....', '...HHHHHHHH...', '..HHHHHHHHHH..', '..HHSSSSSSHH..', '.HHSSSSSSSSHH.', '.HHSKSSSSKSHH.', '.HHSKSSSSKSHH.', '.HHPSSSSSSPHH.', '.HHSSSMMSSSHH.',
  '..HHSSSSSSHH..', '..HHHHHHHHHH..', '.TTTAAAAAATTT.', 'TTTTAAAAAATTTT', 'SS.TAAAAAAT.SS', '...TAAAAAAT...', '...AAAAAAAA...', '...DD....DD...', '...DD....DD...'];
const SARI_PAL = { H: '#2e7d5b', S: '#e9b48c', K: '#0d0d0d', P: '#f09c94', M: '#b5523b', T: '#e07a4f', A: '#c9962a', D: '#4a3a30' };
const GUEST = ['..HHHHHHHH..', '.HHHHHHHHHH.', '.HSSSSSSSSH.', '.SSKSSSSKSS.', '.SSKSSSSKSS.', '.SSSSMMSSSS.', '..SSSSSSSS..', '.CCCCCCCCCC.', 'CCCCCCCCCCCC', 'SSCCCCCCCCSS', '..CCCCCCCC..', '..CCCCCCCC..', '..DD....DD..', '..DD....DD..'];
const guestPal = (c, h, s) => ({ H: h, S: s, K: '#0d0d0d', M: '#a84c3a', C: c, D: '#4a3a30' });
const CUP = ['.cccccccc..', 'WWWWWWWWWW.', 'WWKWWWWKWWW', 'WWKWWWWKW.W', 'WWWWMMWWWWW', 'TTTTTTTTT..', '.WWWWWWWW..', '..WWWWWW...'];
const CUP_PAL = { c: '#9a6a44', W: '#f6f1e6', K: '#0d0d0d', M: '#b5523b', T: '#e07a4f' };
const ENV = ['EEEEEEEEE', 'EFEEEEEFE', 'EEFEEEFEE', 'EEEFGFEEE', 'EEEEGEEEE', 'EEEEEEEEE', 'EEEEEEEEE'];
const LOCK = ['..LLL..', '.L...L.', '.L...L.', 'GGGGGGG', 'GGGkGGG', 'GGGkGGG', 'GGGGGGG', 'GGGGGGG'];
const STAR = ['...S...', '..SSS..', 'SSSSSSS', '.SSSSS.', '.SS.SS.', 'SS...SS'];
const XRED = ['R...R', '.R.R.', '..R..', '.R.R.', 'R...R'];
const TICK = ['......G', '.....GG', 'G...GG.', 'GG.GG..', '.GGG...', '..G....'];

// ── logo SiKasirAI (dari frontend/src/app/icon.svg) ──
const LOGO_STRUK = new Path2D('M19 19H40V83L33 75L26 83L19 75Z');
const LOGO_LENGAN = new Path2D('M44.5 50C56 45 63 35 65 19H81C79 34 73 43 64 49.5C73 56 80 65 82 79H64C61 65 55 55 44.5 50Z');
const SERIF = 'NR, serif', ESPRESSO = '#22140D';   // Newsreader: huruf wordmark
function logo(c, x, y, s) { c.save(); c.translate(x, y); c.scale(s / 100, s / 100); c.fillStyle = ESPRESSO; K.rr(c, 0, 0, 100, 100, 25); c.fill(); c.fillStyle = '#FFF6EC'; c.fill(LOGO_STRUK); c.fillStyle = '#C98A55'; c.fill(LOGO_LENGAN); c.restore(); }
const rp = n => 'Rp ' + Math.round(n).toLocaleString('id-ID');

// ── kartu-kartu (logical px; 1000 px = 1 unit; atas kanvas menghadap −z) ──
function drawNota(c) {
  K.cardBase(c, 360, 300, 'buku nota', 'Catatan manual', { headH: 92, tagCol: C.red });
  const rows = [['Kopi 2', '36rb'], ['Teh es 3', '24rb?'], ['Roti 1', '15rb'], ['Kopi 1', '18rb'], ['Mie 2', '??']];
  rows.forEach(([a, b], i) => { const y = 122 + i * 34, sk = (hash(i * 3.3) - .5) * 6; c.save(); c.translate(0, sk); K.txt(c, a, 34, y, { size: 21, wt: 500, col: C.mute }); K.txt(c, b, 326, y, { size: 21, wt: 700, col: i === 1 || i === 4 ? C.red : C.mute, align: 'right' }); c.restore();
    c.fillStyle = C.line; c.fillRect(30, y + 15, 300, 1.5); });
  c.strokeStyle = C.red; c.lineWidth = 3; c.beginPath(); c.moveTo(30, 191); c.lineTo(250, 183); c.stroke();
}
function drawCalc(c, st) {
  K.cardBase(c, 280, 380, 'kalkulator', 'Hitung manual', { headH: 92, tagCol: C.red });
  c.fillStyle = '#20342e'; K.rr(c, 22, 108, 236, 66, 10); c.fill();
  K.txt(c, st.disp || '0', 244, 142, { size: 36, wt: 700, col: st.err ? '#ff8a7a' : '#e6efe9', align: 'right', font: K.SANS });
  const keys = ['7', '8', '9', '+', '4', '5', '6', '−', '1', '2', '3', '×', '0', '.', 'C', '='];
  keys.forEach((k, i) => { const x = 22 + (i % 4) * 60, y = 192 + Math.floor(i / 4) * 46, on = st.k === i;
    c.fillStyle = on ? C.accent : (i % 4 === 3 ? '#dfe7e2' : C.faint); K.rr(c, x, y, 52, 38, 8); c.fill();
    K.txt(c, k, x + 26, y + 20, { size: 22, wt: 700, col: C.ink, align: 'center', font: K.SANS }); });
}
function drawStok(c, st) {
  K.cardBase(c, 340, 280, 'rak stok', 'Cek manual', { headH: 92, tagCol: C.red });
  const items = [['Kopi', '#9a6a44'], ['Gula', '#f3efe4'], ['Susu', '#f6f6f2'], ['Teh', '#7aa36b'], ['Roti', '#e3b26b'], ['Mie', '#f0d36a']];
  items.forEach(([n, col], i) => { const x = 24 + (i % 3) * 102, y = 108 + Math.floor(i / 3) * 84;
    if (i === 2 && !st.fixed) { c.save(); c.setLineDash([7, 6]); c.strokeStyle = st.empty ? C.red : C.line; c.lineWidth = 3; K.rr(c, x, y, 90, 50, 8); c.stroke(); c.restore();
      if (st.empty) K.txt(c, 'HABIS', x + 45, y + 66, { size: 17, wt: 800, col: C.red, align: 'center', ls: 2 }); else K.txt(c, n, x + 45, y + 66, { size: 17, wt: 600, col: C.mute, align: 'center' }); return; }
    c.fillStyle = col; K.rr(c, x, y, 90, 50, 8); c.fill(); c.strokeStyle = 'rgba(15,42,36,.15)'; c.lineWidth = 2; K.rr(c, x, y, 90, 50, 8); c.stroke();
    K.txt(c, n, x + 45, y + 66, { size: 17, wt: 600, col: i === 2 && st.fixed ? C.green : C.mute, align: 'center' }); });
}
function drawKas(c, st) {
  K.cardBase(c, 300, 300, 'kas harian', 'Buku kas', { headH: 92, tagCol: C.red });
  K.txt(c, 'SEHARUSNYA', 26, 120, { size: 15, wt: 600, col: C.mute, ls: 2 }); K.txt(c, 'Rp 1.250.000', 274, 120, { size: 19, wt: 700, align: 'right' });
  K.txt(c, 'DI LACI', 26, 156, { size: 15, wt: 600, col: C.mute, ls: 2 }); K.txt(c, st.fixed ? 'Rp 1.250.000' : 'Rp 1.165.000', 274, 156, { size: 19, wt: 700, align: 'right' });
  c.fillStyle = C.line; c.fillRect(22, 180, 256, 2);
  K.txt(c, 'SELISIH', 26, 210, { size: 16, wt: 700, col: st.fixed ? C.green : C.red, ls: 3 });
  if (st.fixed) { K.txt(c, 'Rp 0', 26, 254, { size: 40, wt: 700, col: C.green, font: K.SANS }); K.tick(c, 250, 252, 34, C.green, 6); }
  else if (st.show) K.txt(c, '−Rp 85.000', 26, 254, { size: 40, wt: 700, col: C.red, font: K.SANS });
}
function phone(c, st) {
  const w = 300, h = 560; c.clearRect(0, 0, w, h);
  c.fillStyle = C.ink; K.rr(c, 0, 0, w, h, 36); c.fill();
  const scr = st.mode === 'off' ? '#1d332d' : st.mode === 'splash' ? '#e4ece7' : '#f7f9f6';
  c.fillStyle = scr; K.rr(c, 11, 11, w - 22, h - 22, 27); c.fill();
  c.fillStyle = C.ink; K.rr(c, w / 2 - 36, 20, 72, 14, 7); c.fill();
  const light = st.mode !== 'off';
  K.txt(c, '08:00', 30, 30, { size: 17, wt: 700, col: light ? C.ink : '#4d6b61' });
  for (let i = 0; i < 4; i++) { c.fillStyle = light ? C.ink : '#4d6b61'; c.fillRect(214 + i * 7, 36 - (i + 1) * 4, 5, (i + 1) * 4); }
  c.strokeStyle = light ? C.ink : '#4d6b61'; c.lineWidth = 2; K.rr(c, 246, 24, 26, 13, 3); c.stroke(); c.fillStyle = light ? C.ink : '#4d6b61'; c.fillRect(249, 27, 18, 7);
  if (st.mode === 'off' || st.mode === 'ding') {
    K.txt(c, '08:00', 150, 190, { size: 64, wt: 700, col: st.mode === 'off' ? '#4d6b61' : C.ink, align: 'center', font: K.SANS });
    K.txt(c, 'Sabtu, 13 Desember', 150, 240, { size: 18, wt: 500, col: st.mode === 'off' ? '#3e5a51' : C.mute, align: 'center', font: K.SANS });
    if (st.mode === 'ding') { const y = 290; c.fillStyle = C.ink; K.rr(c, 22, y, 256, 92, 18); c.fill(); logo(c, 34, y + 16, 60);
      K.txt(c, 'SiKasirAI', 108, y + 32, { size: 22, wt: 700, col: '#f2eee3', font: K.SANS }); K.txt(c, 'Toko siap dibuka?', 108, y + 62, { size: 18, wt: 500, col: '#c9d6cf', font: K.SANS }); }
    return;
  }
  if (st.mode === 'splash') {
    logo(c, 75, 130, 150);
    K.txt(c, 'SiKasirAI', 150, 330, { size: 52, wt: 500, align: 'center', font: SERIF, col: ESPRESSO, ls: -1 });
    K.txt(c, 'Kasir pintar UMKM', 150, 372, { size: 20, wt: 500, col: C.mute, align: 'center', font: K.SANS });
    c.fillStyle = C.accent; K.rr(c, 95, 420, 110, 8, 4); c.fill();
    return;
  }
  // mode kasir
  K.txt(c, 'Warung Bu Sari', 26, 74, { size: 22, wt: 700, font: K.SANS }); K.tag(c, 'kasir', 28, 100, 13, C.accent, C.mute);
  const P = [['Kopi Susu', 18000, '#9a6a44'], ['Es Teh', 8000, '#c9e0b8'], ['Roti Bakar', 15000, '#e3b26b'], ['Nasi Goreng', 22000, '#e07a4f']];
  P.forEach(([n, pr, col], i) => { const x = 24 + (i % 2) * 130, y = 122 + Math.floor(i / 2) * 116, on = st.press === i;
    c.fillStyle = '#ffffff'; K.rr(c, x, y, 122, 106, 14); c.fill(); c.strokeStyle = on ? C.accent : C.line; c.lineWidth = on ? 5 : 2; K.rr(c, x, y, 122, 106, 14); c.stroke();
    if (!(i === 0 && st.cupOut)) { c.fillStyle = col; K.rr(c, x + 12, y + 10, 98, 46, 9); c.fill(); }
    else { c.save(); c.setLineDash([5, 5]); c.strokeStyle = C.line; c.lineWidth = 2; K.rr(c, x + 12, y + 10, 98, 46, 9); c.stroke(); c.restore(); }
    K.txt(c, n, x + 12, y + 72, { size: 16, wt: 700, font: K.SANS }); K.txt(c, (pr / 1000) + '.000', x + 12, y + 94, { size: 15, wt: 600, col: C.mute }); });
  c.fillStyle = C.line; c.fillRect(22, 362, 256, 2);
  K.tag(c, 'pesanan', 26, 384, 13, C.accent, C.mute);
  const lines = st.cart || [];
  lines.forEach(([n, pr], i) => { K.txt(c, n + ' ×1', 26, 412 + i * 26, { size: 17, wt: 600, font: K.SANS }); K.txt(c, (pr / 1000) + '.000', 274, 412 + i * 26, { size: 17, wt: 600, align: 'right' }); });
  K.txt(c, 'TOTAL', 26, 470, { size: 16, wt: 700, col: C.mute, ls: 2 }); K.txt(c, rp(st.total || 0), 274, 470, { size: 24, wt: 800, align: 'right' });
  c.fillStyle = st.paid ? C.green : st.pay ? '#a97c1f' : C.accent; K.rr(c, 22, 492, 256, 46, 23); c.fill();
  K.txt(c, st.paid ? 'LUNAS ✓' : 'BAYAR', 150, 516, { size: 20, wt: 800, col: st.paid ? '#ffffff' : C.ink, align: 'center', ls: 3 });
}
// QR palsu tapi rapi: tiga kotak finder + modul deterministik
const QR = (() => { const n = 21, g = []; const fin = (i, j) => [[0, 0], [14, 0], [0, 14]].some(([a, b]) => i >= a && i < a + 7 && j >= b && j < b + 7);
  const finOn = (i, j) => { for (const [a, b] of [[0, 0], [14, 0], [0, 14]]) if (i >= a && i < a + 7 && j >= b && j < b + 7) { const x = i - a, y = j - b; return x === 0 || y === 0 || x === 6 || y === 6 || (x >= 2 && x <= 4 && y >= 2 && y <= 4); } return false; };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const on = fin(i, j) ? finOn(i, j) : hash(i * 13.1 + j * 7.7) < .47; if (on) g.push([i, j]); } return g; })();
const QS = 6, QX = 26, QY = 158;
function drawBayar(c, st) {
  K.cardBase(c, 340, 300, 'bayar', 'Tunai · QRIS', { headH: 92 });
  const seg2 = (s, x, on) => { c.fillStyle = on ? C.accent : C.faint; K.rr(c, x, 104, 140, 40, 12); c.fill(); K.txt(c, s, x + 70, 125, { size: 17, wt: 800, col: C.ink, align: 'center', ls: 2 }); };
  seg2('TUNAI', 24, !st.qris); seg2('QRIS', 176, st.qris);
  c.fillStyle = '#ffffff'; c.fillRect(QX - 6, QY - 6, 21 * QS + 12, 21 * QS + 12);
  c.fillStyle = st.qr3d ? 'rgba(15,42,36,.18)' : C.ink; for (const [i, j] of QR) c.fillRect(QX + i * QS, QY + j * QS, QS, QS);
  K.txt(c, 'TOTAL', 176, 178, { size: 14, wt: 700, col: C.mute, ls: 2 }); K.txt(c, 'Rp 33.000', 176, 208, { size: 26, wt: 800 });
  if (st.paid) { K.txt(c, 'LUNAS', 176, 256, { size: 30, wt: 700, col: C.green, font: K.SANS }); K.tick(c, 300, 254, 28, C.green, 5); }
  else K.txt(c, 'MENUNGGU…', 176, 256, { size: 16, wt: 600, col: C.mute, ls: 1 });
}
function drawWA(c, st) {
  const w = 240, h = 400; c.clearRect(0, 0, w, h);
  c.fillStyle = C.ink; K.rr(c, 0, 0, w, h, 30); c.fill(); c.fillStyle = '#f3f6f2'; K.rr(c, 9, 9, w - 18, h - 18, 23); c.fill();
  c.fillStyle = C.wa; K.rr(c, 9, 9, w - 18, 64, 23); c.fill(); c.fillRect(9, 50, w - 18, 23);
  c.fillStyle = '#dff3e6'; c.beginPath(); c.arc(40, 46, 15, 0, 7); c.fill(); K.txt(c, 'Pelanggan', 64, 47, { size: 18, wt: 700, col: '#ffffff', font: K.SANS });
  const bub = (s, x, y, mine) => { c.font = `600 15px ${K.SANS}`; const tw = c.measureText(s).width + 22; const xx = mine ? w - 18 - tw : 18; c.fillStyle = mine ? '#d6f2df' : '#ffffff'; K.rr(c, xx, y, tw, 32, 12); c.fill(); K.txt(c, s, xx + 11, y + 17, { size: 15, wt: 600, font: K.SANS }); };
  bub('Pesan kopi ya kak', 0, 92, false);
  if (st.receipt) { const x = 58, y = 140; c.fillStyle = '#d6f2df'; K.rr(c, x, y, 164, 156, 14); c.fill(); c.fillStyle = '#ffffff'; K.rr(c, x + 8, y + 8, 148, 140, 8); c.fill();
    K.txt(c, 'STRUK #0127', x + 82, y + 26, { size: 14, wt: 800, align: 'center', ls: 1 }); c.fillStyle = C.line; c.fillRect(x + 16, y + 40, 132, 1.5);
    K.txt(c, 'Kopi Susu', x + 16, y + 58, { size: 12, wt: 600, font: K.SANS }); K.txt(c, '18.000', x + 148, y + 58, { size: 12, wt: 600, align: 'right' });
    K.txt(c, 'Roti Bakar', x + 16, y + 80, { size: 12, wt: 600, font: K.SANS }); K.txt(c, '15.000', x + 148, y + 80, { size: 12, wt: 600, align: 'right' });
    c.fillRect(x + 16, y + 96, 132, 1.5); K.txt(c, 'TOTAL', x + 16, y + 116, { size: 12, wt: 800 }); K.txt(c, '33.000', x + 148, y + 116, { size: 14, wt: 800, align: 'right' });
    K.txt(c, 'LUNAS ✓', x + 82, y + 136, { size: 12, wt: 800, col: C.green, align: 'center' }); }
  if (st.banner > 0) { const y = -84 + 112 * st.banner; c.fillStyle = 'rgba(15,42,36,.95)'; K.rr(c, 16, y, w - 32, 84, 16); c.fill();
    c.fillStyle = C.wa; K.rr(c, 28, y + 18, 46, 46, 12); c.fill(); K.txt(c, '✓', 51, y + 42, { size: 24, wt: 800, col: '#fff', align: 'center' });
    K.txt(c, 'Struk #0127', 86, y + 30, { size: 17, wt: 700, col: '#ffffff', font: K.SANS }); K.txt(c, 'Rp 33.000', 86, y + 58, { size: 16, wt: 600, col: '#c9d6cf' }); }
}
function drawOffline(c, st) {
  K.cardBase(c, 340, 280, 'offline', 'Tetap jualan', { headH: 92, tagCol: st.sync ? C.green : C.accent });
  c.fillStyle = st.sync ? '#cfe9da' : '#e5e9e7'; for (const [x, y, r] of [[70, 162, 30], [104, 148, 38], [140, 166, 28]]) { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }
  c.fillRect(46, 162, 116, 32);
  if (st.sync) K.tick(c, 104, 172, 40, C.green, 8); else if (st.off) K.cross(c, 104, 170, 32, C.red, 8);
  K.txt(c, st.sync ? 'TERSINKRON' : st.off ? 'TANPA INTERNET' : 'ONLINE', 28, 236, { size: 16, wt: 800, col: st.sync ? C.green : st.off ? C.red : C.mute, ls: 2 });
  c.save(); c.setLineDash([7, 6]); c.strokeStyle = C.line; c.lineWidth = 3; K.rr(c, 208, 112, 110, 100, 12); c.stroke(); c.restore();
  K.txt(c, 'ANTREAN', 263, 232, { size: 14, wt: 700, col: C.mute, align: 'center', ls: 2 }); K.txt(c, String(st.n || 0), 263, 258, { size: 24, wt: 800, align: 'center' });
}
const BARS = [70, 95, 82, 118, 140, 168, 150], DAYS = ['S', 'S', 'R', 'K', 'J', 'S', 'M'];
function drawLaporan(c, st) {
  K.cardBase(c, 440, 320, 'laporan', 'Penjualan · Laba', { headH: 92 });
  c.fillStyle = C.line; c.fillRect(24, 286, 236, 2);
  DAYS.forEach((d, i) => K.txt(c, d, 44 + i * 32, 302, { size: 13, wt: 600, col: C.mute, align: 'center' }));
  K.txt(c, 'PENJUALAN', 284, 122, { size: 14, wt: 700, col: C.mute, ls: 2 }); K.txt(c, 'Rp ' + (4.8 * (st.p || 0)).toFixed(1).replace('.', ',') + ' jt', 284, 154, { size: 26, wt: 800 });
  K.txt(c, 'LABA', 284, 196, { size: 14, wt: 700, col: C.mute, ls: 2 }); K.txt(c, 'Rp ' + (1.6 * (st.p || 0)).toFixed(1).replace('.', ',') + ' jt', 284, 228, { size: 26, wt: 800, col: C.accent });
  K.txt(c, 'EKSPOR', 284, 272, { size: 13, wt: 700, col: C.mute, ls: 2 });
}
function drawAI(c, st) {
  K.cardBase(c, 320, 300, 'asisten ai', 'Tanya apa saja', { headH: 92 });
  const Q = 'Produk terlaris minggu ini?', A = 'Kopi Susu, 142 cup';
  if (st.q > 0) { const s = Q.slice(0, st.q); c.font = `600 16px ${K.SANS}`; const tw = Math.max(40, c.measureText(Q).width + 24); c.fillStyle = C.ink; K.rr(c, 300 - tw, 106, tw, 38, 14); c.fill(); K.txt(c, s, 300 - tw + 12, 126, { size: 16, wt: 600, col: '#f2eee3', font: K.SANS }); }
  if (st.a > 0) { const s = A.slice(0, st.a); c.fillStyle = C.faint; K.rr(c, 20, 158, 196, 48, 14); c.fill(); c.fillStyle = C.accent; c.beginPath(); c.arc(36, 182, 7, 0, 7); c.fill();
    K.txt(c, s, 52, 183, { size: 18, wt: 700, font: K.SANS }); }
}
function drawShift(c, st) {
  K.cardBase(c, 300, 280, 'shift', 'Dipakai bersama', { headH: 92 });
  [['PAGI', '07–15', 'Rina'], ['SORE', '15–23', 'Dodi']].forEach(([a, b, n], i) => { const y = 104 + i * 50, on = st.act === i;
    c.fillStyle = on ? C.accent : C.faint; K.rr(c, 20, y, 260, 40, 12); c.fill();
    K.txt(c, a, 34, y + 21, { size: 15, wt: 800, ls: 2 }); K.txt(c, b, 108, y + 21, { size: 15, wt: 600, col: on ? C.ink : C.mute }); K.txt(c, n, 268, y + 21, { size: 16, wt: 700, align: 'right', font: K.SANS }); });
  c.fillStyle = '#ffffff'; K.rr(c, 20, 212, 118, 50, 10); c.fill(); K.rr(c, 162, 212, 118, 50, 10); c.fill();
  c.strokeStyle = C.line; c.lineWidth = 2; K.rr(c, 20, 212, 118, 50, 10); c.stroke(); K.rr(c, 162, 212, 118, 50, 10); c.stroke();
  K.txt(c, 'TOKO A', 79, 238, { size: 15, wt: 800, align: 'center', ls: 2 }); K.txt(c, 'TOKO B', 221, 238, { size: 15, wt: 800, align: 'center', ls: 2 });
}

export function build(ctx) {
  const { world, ev } = ctx, scene = world.scene;
  ctx.fx = { flash: 0 };
  const mat = (col, r = .5, extra = {}) => new THREE.MeshStandardMaterial({ color: col, roughness: r, ...extra });

  // kartu
  const cv = {}, cd = {}, state = {};
  const mk = (n, draw, init, thick = TOP) => { const d = CARDS[n], [c, x] = K.canvas(d.w * 1000, d.h * 1000, 3.4); cv[n] = x; draw(x, init); state[n] = JSON.stringify(init); const g = card(world, c, d.w, d.h, thick); g.position.copy(d.c); g.rotation.y = d.yaw; scene.add(g); cd[n] = g; };
  const re = (n, draw, st) => { const k = JSON.stringify(st); if (k === state[n]) return; state[n] = k; draw(cv[n], st); cd[n].userData.redraw(); };
  mk('nota', drawNota, {}); mk('calc', drawCalc, { disp: '0' }); mk('stok', drawStok, {}); mk('kas', drawKas, {});
  mk('phone', phone, { mode: 'off' }, PH); mk('bayar', drawBayar, {}); mk('struk', drawWA, {}, PH); mk('offline', drawOffline, {});
  mk('laporan', drawLaporan, {}); mk('ai', drawAI, {}); mk('shift', drawShift, { act: 0 });
  const STATIONS = ['nota', 'calc', 'stok', 'kas', ...ORDER].map(n => cd[n]);

  // tent card pembuka di sisi manual
  const tent = new THREE.Group(); scene.add(tent);
  const TENT = { w: .2, h: .07, lean: .2 };
  { const [c, x] = K.canvas(800, 280, 1); x.fillStyle = C.card; x.fillRect(0, 0, 800, 280); K.grain(x, 800, 280, 9, 3000); x.fillStyle = C.red; x.fillRect(0, 0, 18, 280);
    K.txt(x, 'TOKO MANUAL', 56, 112, { size: 96, wt: 700, font: K.SANS, ls: 4 }); K.txt(x, 'SEBELUM SIKASIRAI', 60, 214, { size: 44, wt: 700, col: C.red, ls: 8 });
    const face = new THREE.MeshStandardMaterial({ map: world.tex(x.canvas), roughness: .8 }), plain = new THREE.MeshStandardMaterial({ color: C.card, roughness: .85 });
    const f = new THREE.Mesh(new THREE.BoxGeometry(TENT.w, TENT.h, .0012), [plain, plain, plain, plain, face, plain]), b = new THREE.Mesh(new THREE.BoxGeometry(TENT.w, TENT.h, .0012), plain);
    const dz = Math.sin(TENT.lean) * TENT.h / 2, hy = Math.cos(TENT.lean) * TENT.h / 2;
    f.position.set(0, hy, dz); f.rotation.x = -TENT.lean; b.position.set(0, hy, -dz); b.rotation.x = TENT.lean; f.castShadow = b.castShadow = f.receiveShadow = true; tent.add(f, b);
    tent.position.set(-1.40, 0, -.06); tent.rotation.y = .38; }

  // props: pulpen, sticky notes, mug kopi, earbuds, kaleng kas, printer Bluetooth
  {
    const pen = new THREE.Group(); const body = new THREE.Mesh(new THREE.CylinderGeometry(.0065, .0065, .15, 20), mat('#2a3d36', .35)); body.rotation.z = Math.PI / 2; pen.add(body);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(.0065, .02, 20), mat('#c9ccd4', .3, { metalness: .6 })); tip.rotation.z = -Math.PI / 2; tip.position.x = .085; pen.add(tip);
    pen.position.set(-1.68, .0065, .62); pen.rotation.y = .7; pen.traverse(o => o.castShadow = true); scene.add(pen);
    for (let i = 0; i < 4; i++) { const n = new THREE.Mesh(rbox(.11, .0016, .11, .002), mat(i === 3 ? '#f4d27a' : '#efc86a', .85)); n.position.set(1.02, .0008 + i * .0016, .72); n.rotation.y = -.25 + i * .03; n.castShadow = n.receiveShadow = true; scene.add(n); }
    const mug = new THREE.Group(); const cup = new THREE.Mesh(new THREE.CylinderGeometry(.052, .048, .1, 40, 1, true), mat('#f3efe7', .45, { side: THREE.DoubleSide })); cup.position.y = .05; mug.add(cup);
    const bottom = new THREE.Mesh(new THREE.CircleGeometry(.048, 40), mat('#f3efe7', .45)); bottom.rotation.x = -Math.PI / 2; bottom.position.y = .002; mug.add(bottom);
    const coffee = new THREE.Mesh(new THREE.CircleGeometry(.049, 40), mat('#6b4a32', .25)); coffee.rotation.x = -Math.PI / 2; coffee.position.y = .085; mug.add(coffee);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(.026, .007, 12, 24, Math.PI), mat('#f3efe7', .45)); handle.rotation.z = -Math.PI / 2; handle.position.set(.052, .05, 0); mug.add(handle);
    mug.position.set(.10, 0, -.74); mug.rotation.y = 2.4; mug.traverse(o => o.castShadow = o.receiveShadow = true); scene.add(mug);
    const bud = x => { const g = new THREE.Group(); const head = new THREE.Mesh(new THREE.SphereGeometry(.012, 20, 14), mat('#fbfbfb', .3)); head.scale.set(1, .8, 1); head.position.y = .01; g.add(head);
      const stem = new THREE.Mesh(new THREE.CapsuleGeometry(.0045, .03, 6, 12), mat('#fbfbfb', .3)); stem.rotation.z = Math.PI / 2; stem.position.set(.022, .006, 0); g.add(stem); g.position.copy(x); g.traverse(o => o.castShadow = true); scene.add(g); return g; };
    const b1 = bud(V(1.58, 0, .68)), b2 = bud(V(1.65, 0, .76)); b1.rotation.y = .6; b2.rotation.y = 2.2;
  }
  const tin = new THREE.Group(); scene.add(tin);
  { const body = new THREE.Mesh(new THREE.CylinderGeometry(.045, .045, .05, 32), mat('#c0463a', .45, { metalness: .2 })); body.position.y = .025; tin.add(body);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(.047, .047, .008, 32), mat('#d9d4c7', .35, { metalness: .5 })); lid.position.set(.02, .058, .03); lid.rotation.x = .5; tin.add(lid);
    for (let i = 0; i < 3; i++) { const coin = new THREE.Mesh(new THREE.CylinderGeometry(.012, .012, .003, 20), mat('#c9a43a', .3, { metalness: .7 })); coin.position.set(-.07 + i * .022, .0015 + (i === 1 ? .003 : 0), .03 + i * .01); tin.add(coin); }
    tin.position.set(-.16, 0, -.56); tin.traverse(o => o.castShadow = o.receiveShadow = true); }
  const printer = new THREE.Group(); scene.add(printer);
  const PRN = at('struk', 330, 70, 0);
  const receiptG = new THREE.Group();
  let led;
  { const body = new THREE.Mesh(rbox(.11, .05, .085, .012), mat('#2a3d36', .5)); body.position.y = .025; printer.add(body);
    const slot = new THREE.Mesh(rbox(.07, .004, .012, .002), mat('#121e1b', .6)); slot.position.set(0, .05, .025); printer.add(slot);
    led = new THREE.Mesh(new THREE.SphereGeometry(.0045, 12, 10), new THREE.MeshStandardMaterial({ color: C.blue, emissive: C.blue, emissiveIntensity: 0 })); led.position.set(.04, .051, -.03); printer.add(led);
    const [c, x] = K.canvas(64, 160, 3); x.fillStyle = '#ffffff'; x.fillRect(0, 0, 64, 160); for (let i = 0; i < 9; i++) { x.fillStyle = i === 7 ? C.ink : '#9fb0a8'; x.fillRect(8, 12 + i * 16, i === 7 ? 48 : 30 + (i * 13 % 20), i === 7 ? 5 : 3); }
    const paper = new THREE.Mesh(new THREE.PlaneGeometry(.06, .15), new THREE.MeshStandardMaterial({ map: world.tex(c), roughness: .8, side: THREE.DoubleSide })); paper.rotation.x = -Math.PI / 2; paper.position.set(0, 0, .075); receiptG.add(paper);
    receiptG.position.set(0, .05, .025); printer.add(receiptG);
    printer.position.copy(PRN); printer.rotation.y = -.06; printer.traverse(o => o.castShadow = o.receiveShadow = true); }

  // cahaya jendela di atas meja
  { const [c, x] = K.canvas(512, 512, 1); x.filter = 'blur(26px)'; x.fillStyle = 'rgba(255,236,205,1)';
    for (const [a, b] of [[60, 60], [270, 60], [60, 270], [270, 270]]) x.fillRect(a, b, 180, 180); x.filter = 'none';
    const lm = new THREE.MeshBasicMaterial({ map: world.tex(c), transparent: true, opacity: .2, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    for (const [px, pz, s, r] of [[-.9, .1, 1.1, .5], [.7, -.1, 1.0, .4], [1.5, .1, .8, .5]]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(s, s * .8), lm); m.rotation.set(-Math.PI / 2, 0, r); m.position.set(px, .0003, pz); m.renderOrder = 1; scene.add(m); } }

  // rute emas: HP → bayar → struk → offline → laporan → AI → shift
  const RP = [at('phone', 300, 280, 0), V(.22, 0, -.12), at('bayar', 170, 300, 0), V(.42, 0, .02), at('struk', 120, 0, 0), V(.70, 0, .02), at('offline', 0, 200, 0), at('offline', 340, 200, 0),
    V(1.08, 0, -.06), at('laporan', 220, 0, 0), V(1.30, 0, -.02), at('ai', 160, 300, 0), V(1.55, 0, -.06), at('shift', 150, 0, 0)];
  const route = new THREE.CatmullRomCurve3(RP.map(p => V(p.x, .0016, p.z)));
  const NR = 150, rpts = [...Array(NR)].map((_, k) => route.getPointAt((k + .5) / NR));
  const under = (x, z, pad = .012) => Object.values(CARDS).some(d => { const q = V(x - d.c.x, 0, z - d.c.z).applyAxisAngle(YAX, -d.yaw); return Math.abs(q.x) < d.w / 2 + pad && Math.abs(q.z) < d.h / 2 + pad; });
  const routeIdx = rpts.map((p, k) => under(p.x, p.z) ? -1 : k).filter(k => k >= 0);
  const routeMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(.0068, .0068, .0026, 18), new THREE.MeshStandardMaterial({ color: C.accent, roughness: .45, emissive: C.accent, emissiveIntensity: 0 }), routeIdx.length); routeMesh.castShadow = true; scene.add(routeMesh);

  // cincin benturan
  const RINGS = [[T.buried, 'nota', C.red], [T.habis, 'stok', C.red], [T.ding, 'phone', C.accent], [T.splash, 'phone', C.accent], [T.lunas, 'bayar', C.green], [T.sync, 'offline', C.green], [T.lock, 'shift', C.accent], [T.title + .25, null, C.accent]];
  const rings = RINGS.map(([t, n, col]) => { const m = new THREE.Mesh(new THREE.RingGeometry(.97, 1, 96), new THREE.MeshBasicMaterial({ color: col, transparent: true, depthWrite: false, fog: false })); m.rotation.x = -Math.PI / 2; m.renderOrder = 2; scene.add(m); return { m, t, n }; });

  // badge langkah (pil emas menghadap kamera, tanpa bayangan)
  const BADGE = [['1  KASIR', 'phone', 150, -20, .07], ['2  BAYAR', 'bayar', 260, -10, .06], ['3  STRUK', 'struk', 120, -20, .06], ['4  OFFLINE', 'offline', 240, -10, .06],
    ['5  LAPORAN', 'laporan', 330, -10, .06], ['6  ASISTEN AI', 'ai', 200, -10, .06], ['7  SHIFT', 'shift', 200, -10, .06]];
  const badges = BADGE.map(([s, n, u, v, y], i) => { const m = pill(world, s, { h: .034, size: 44, font: K.SANS, wt: 700, fg: C.ink }); m.castShadow = false; m.renderOrder = 3; return { m, p: at(n, u, v, y), t0: STATION_T[i] + .3 }; });
  const pdf = pill(world, 'PDF', { h: .026, size: 40, bg: C.ink, fg: '#f2eee3' }), xls = pill(world, 'EXCEL', { h: .026, size: 40, bg: C.green, fg: '#ffffff' });
  const antre = pill(world, 'ANTRE!', { h: .026, size: 40, bg: C.red, fg: '#ffffff', font: K.SANS, wt: 700 });
  for (const m of [pdf, xls, antre]) m.castShadow = false;

  // cast
  const sari = makeMonster(toArt(SARI, SARI_PAL), .0072, 'sari', .9);
  const guests = [['#4f9bd1', '#4a3426', '#e9b48c'], ['#e8c96a', '#6b4a32', '#c98e64'], ['#9aa9b8', '#4a3426', '#f1c7a1']].map(([c, h, s], i) => makeMonster(toArt(GUEST, guestPal(c, h, s)), .0064, 'guest' + i, .9));
  const buyer = makeMonster(toArt(GUEST, guestPal('#7fbf9a', '#4a3426', '#d9a27a')), .0064, 'buyer', .9);
  const rina = makeMonster(toArt(GUEST, guestPal('#e07a4f', '#4a3426', '#e9b48c')), .0062, 'rina', .9), dodi = makeMonster(toArt(GUEST, guestPal('#4f9bd1', '#6b4a32', '#c98e64')), .0062, 'dodi', .9);
  const cup = makeMonster(toArt(CUP, CUP_PAL), .0062, 'cup', .9), trophy = makeMonster(toArt(CUP, CUP_PAL), .0072, 'trophy', .9);
  const env = makeMonster(toArt(ENV, { E: '#fbf6ea', F: '#c9b98f', G: C.wa }), .0068, 'env', .8);
  const lock = makeMonster(toArt(LOCK, { L: '#8a96a0', G: C.accent, k: '#2a3d36' }), .0078, 'lock', .9);
  const star = makeMonster(toArt(STAR, { S: '#e2b23a' }), .0062, 'star', .8);
  const xr = makeMonster(toArt(XRED, { R: C.red }), .011, 'x', .6);
  const ticks = [0, 1, 2].map(i => makeMonster(toArt(TICK, { G: C.green }), .0085, 'tick' + i, .6));
  for (const m of [sari, ...guests, buyer, rina, dodi, cup, trophy, env, lock, star, xr, ...ticks]) scene.add(m.root);

  // nota berjatuhan (instanced) + kubus data
  const NS = 22;
  const notaTex = (() => { const [c, x] = K.canvas(50, 66, 3); x.fillStyle = '#fbf8ef'; x.fillRect(0, 0, 50, 66); for (let i = 0; i < 6; i++) { x.fillStyle = i === 2 ? 'rgba(217,68,58,.6)' : 'rgba(94,122,112,.55)'; x.fillRect(6, 10 + i * 9, 18 + (i * 7 % 20), 2.5); } return world.tex(c); })();
  const sheets = new THREE.InstancedMesh(rbox(.05, .0012, .066, .0006), new THREE.MeshStandardMaterial({ map: notaTex, roughness: .85 }), NS); sheets.castShadow = sheets.receiveShadow = true; scene.add(sheets);
  const P_NOTA = at('nota', 200, 175, TOP);
  const SH = [...Array(NS)].map((_, k) => { const a = hash(k * 3.7) * 6.28, r = .015 + hash(k * 5.1) * .07;
    return { t0: T.rain[0] + k / NS * (T.rain[1] - T.rain[0] - .2), land: P_NOTA.clone().add(V(Math.cos(a) * r * .7, .052 + k * .0016 - r * .35, Math.sin(a) * r * .6)), rot: hash(k * 9.1) * 6.28, tilt: (hash(k * 2.3) - .5) * .5,
      blow: V(Math.cos(a) * (.12 + hash(k * 4.4) * .14), 0, Math.sin(a) * (.1 + hash(k) * .12)), rest: at('nota', 20 + hash(k * 6.6) * 320, 100 + hash(k * 8.8) * 190, .006 + k * .0008).add(V((hash(k * 1.9) - .5) * .16, 0, (hash(k * 2.9) - .5) * .1)) }; });
  const CUBES = 40, cubes = new THREE.InstancedMesh(rbox(.016, .016, .016, .0035), new THREE.MeshStandardMaterial({ color: C.accent, roughness: .4, emissive: C.accent, emissiveIntensity: .15 }), CUBES); cubes.castShadow = true; scene.add(cubes);
  const QRM = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: C.ink, roughness: .5 }), QR.length); QRM.castShadow = true; scene.add(QRM);
  const BARM = new THREE.InstancedMesh(rbox(1, 1, 1, .08), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: .45 }), BARS.length); BARM.castShadow = true; scene.add(BARM);
  BARS.forEach((_, i) => BARM.setColorAt(i, new THREE.Color(i === 5 ? C.accent : '#7fb59a')));

  // judul akhir: kartu besar di ruang kosong depan-tengah
  const BIG = { w: .82, h: .32, c: V(.10, 0, .76), yaw: -.02 };
  const bigTitle = new THREE.Group(); scene.add(bigTitle);
  { const [c, x] = K.canvas(820, 320, 3); x.fillStyle = C.card; K.rr(x, 0, 0, 820, 320, 22); x.fill(); K.grain(x, 820, 320, 13, 6000);
    x.fillStyle = C.accent; x.fillRect(0, 0, 20, 320);
    logo(x, 54, 50, 150);
    K.txt(x, 'SiKasirAI', 236, 108, { size: 102, wt: 500, font: SERIF, col: ESPRESSO, ls: -2 });
    K.txt(x, 'Coba gratis di sikasirai.com', 240, 196, { size: 42, wt: 700, font: K.SANS, col: '#a97c1f' });
    K.txt(x, 'GRATIS  ·  PRO Rp129rb/bln', 242, 262, { size: 26, wt: 600, col: C.mute, ls: 3 });
    const g = card(world, c, BIG.w, BIG.h, .007); bigTitle.add(g); bigTitle.position.copy(BIG.c); bigTitle.rotation.y = BIG.yaw; }
  const bigAt = (u, v, y = .0075) => V(u / 1000 - BIG.w / 2, y, v / 1000 - BIG.h / 2).applyAxisAngle(YAX, BIG.yaw).add(BIG.c);

  // ── jalur Bu Sari ──
  const P_CALC = at('calc', 30, 430, 0), P_STOK = at('stok', -50, 235, 0), P_KAS = at('kas', -50, 200, 0);
  const SPOT = Object.fromEntries(ORDER.map(n => [n, spot(n)]));
  const P_TITLE = bigAt(760, 170, .007);
  const sariHops = [
    { t0: T.dig - .02, t1: T.dig + .4, from: P_NOTA, to: P_NOTA, h: .07 },
    { t0: T.toCalc[0], t1: T.toCalc[1], from: P_NOTA, to: P_CALC, h: .16 },
    { t0: T.toStok[0], t1: T.toStok[1], from: P_CALC, to: P_STOK, h: .2 },
    { t0: T.toKas[0], t1: T.toKas[1], from: P_STOK, to: P_KAS, h: .18 },
    { t0: T.toPhone[0][0], t1: T.toPhone[0][1], from: P_KAS, to: at('kas', 150, 360, 0), h: .1 },
    { t0: T.toPhone[1][0], t1: T.toPhone[1][1], from: at('kas', 150, 360, 0), to: V(-.24, 0, .12), h: .12 },
    { t0: T.toPhone[2][0], t1: T.toPhone[2][1], from: V(-.24, 0, .12), to: SPOT.phone, h: .14 },
    ...T.hops.map(([a, b], i) => ({ t0: a, t1: b, from: SPOT[ORDER[i]], to: SPOT[ORDER[i + 1]], h: .2 })),
    { t0: T.leap[0], t1: T.leap[1], from: SPOT.shift, to: P_TITLE, h: .45 },
  ];
  // antrean di kalkulator, pembeli di HP, dua kasir di kartu shift
  const Q_POS = [0, 1, 2].map(k => at('calc', 340 + k * 78, 250 + k * 14, 0));
  const P_BUYER = at('phone', 350, 430, 0);
  const RINA = [at('shift', 345, 100, 0), at('shift', 345, 215, 0)];   // Rina di depan (pagi) → belakang (sore), Dodi sebaliknya

  // ── teks dunia yang harus terbaca ──
  const uv = (n, u0, v0, u1, v1, y = TOP) => () => [at(n, u0, v0, y), at(n, u1, v0, y), at(n, u0, v1, y), at(n, u1, v1, y)];
  const tentBox = (y0, y1) => () => { const f = tent.children[0]; f.updateMatrixWorld(); return [[-.5, y0], [.5, y0], [-.5, y1], [.5, y1]].map(([x, y]) => V(x * TENT.w, (.5 - y) * TENT.h, .0007).applyMatrix4(f.matrixWorld)); };
  const pillBox = m => () => { m.updateMatrixWorld(); const hw = m.w / 2, hh = m.geometry.parameters.height / 2; return [[-hw, -hh], [hw, -hh], [-hw, hh], [hw, hh]].map(([x, y]) => V(x, y, 0).applyMatrix4(m.matrixWorld)); };
  ctx.read = [
    ['tent', 'TOKO MANUAL', 0.6, 5.4, tentBox(.15, .55)],
    ['selisih', 'SELISIH −Rp 85.000', T.selisih + .3, 14.4, uv('kas', 20, 190, 280, 280)],
    ['splash', 'SiKasirAI', T.splash + .4, 21.9, uv('phone', 40, 300, 260, 390, PH)],
    ['total', 'TOTAL Rp 33.000', T.total[1], 27.6, uv('phone', 20, 455, 280, 485, PH)],
    ['lunas', 'LUNAS', T.lunas + .1, 33.5, uv('bayar', 170, 236, 320, 276)],
    ['banner', 'Struk #0127', T.banner + .3, 38.8, uv('struk', 16, 10, 224, 96, PH)],
    ['sync', 'TERSINKRON', T.sync + .1, 46.0, uv('offline', 20, 222, 210, 250)],
    ['laba', 'LABA Rp 1,6 jt', T.nums[1], 51.5, uv('laporan', 280, 182, 430, 244)],
    ['answer', 'Kopi Susu, 142 cup', T.answer[1], 57.5, uv('ai', 20, 158, 216, 206)],
    ['big-name', 'SiKasirAI', T.title + .3, VDUR + 1, () => [bigAt(230, 50), bigAt(700, 50), bigAt(230, 160), bigAt(700, 160)]],
    ['big-cta', 'Coba gratis di sikasirai.com', T.title + .3, VDUR + 1, () => [bigAt(236, 170), bigAt(800, 170), bigAt(236, 222), bigAt(800, 222)]],
  ];

  // ── event suara ──
  ev.push(...[...Array(NS)].map((_, k) => ({ t: SH[k].t0 + .45, type: 'paper', k })).filter((_, k) => k % 3 === 0), { t: T.buried, type: 'land', v: 1 }, { t: T.dig, type: 'pop', k: 0 }, { t: T.dig + .1, type: 'paper', k: 30 },
    { t: T.toCalc[0], type: 'jump' }, { t: T.toCalc[1], type: 'land', v: .5 },
    ...[...Array(12)].map((_, i) => ({ t: T.keys[0] + i * .25, type: 'key' })), { t: T.err, type: 'wrong' },
    { t: T.toStok[0], type: 'jump' }, { t: T.toStok[1], type: 'land', v: .5 }, { t: T.habis - .25, type: 'drop' }, { t: T.habis, type: 'slam' },
    { t: T.toKas[0], type: 'jump' }, { t: T.toKas[1], type: 'land', v: .5 }, { t: T.selisih, type: 'wrong' }, { t: T.slump, type: 'land', v: .3 },
    { t: T.ding, type: 'ding' }, ...T.toPhone.flatMap(([a, b], i) => [{ t: a, type: i === 2 ? 'jump' : 'hop', k: i }, { t: b, type: 'land', v: .4 }]), { t: T.splash, type: 'pop', k: 0, big: 1 },
    ...[...Array(10)].map((_, i) => ({ t: T.route[0] + i * .125, type: 'dot', k: i })),
    ...STATION_T.map((t, i) => ({ t: t + .3, type: 'badge', k: i })),
    { t: T.tap1, type: 'tap' }, { t: T.cup[0], type: 'pop', k: 2 }, { t: T.cup[1], type: 'land', v: .3 }, { t: T.tap2, type: 'tap' }, ...[...Array(5)].map((_, i) => ({ t: T.total[0] + i * .125, type: 'key' })), { t: T.payBtn, type: 'tap' },
    { t: 24.2, type: 'pop', k: 4 },
    ...T.hops.flatMap(([a, b]) => [{ t: a, type: 'jump' }, { t: b, type: 'land', v: .45 }]),
    { t: T.qris, type: 'tap' }, ...[...Array(6)].map((_, i) => ({ t: T.qrRise[0] + i * .125, type: 'dot', k: i })), ...[...Array(7)].map((_, i) => ({ t: T.payRun[0] + i * .125, type: 'dot', k: i + 2 })), { t: T.lunas, type: 'sharp' }, { t: T.lunas + .1, type: 'coin' },
    { t: T.envFly[0] - .25, type: 'pop', k: 3 }, { t: T.envFly[0], type: 'fly' }, ...T.taps.map(t => ({ t, type: 'tap' })), { t: T.banner, type: 'banner' }, { t: T.receipt, type: 'ding' }, { t: T.print[0], type: 'print', d: T.print[1] - T.print[0] },
    { t: T.off, type: 'weak' }, ...T.orders.map((t, i) => ({ t, type: 'pop', k: i + 1 })), { t: T.sync, type: 'sharp' }, ...[...Array(8)].map((_, i) => ({ t: T.syncRun[0] + i * .125, type: 'dot', k: i })),
    ...BARS.map((_, i) => ({ t: T.bars[0] + i * .125, type: 'dot', k: i })), ...[...Array(8)].map((_, i) => ({ t: T.nums[0] + i * .125, type: 'key' })), { t: T.pdf, type: 'badge', k: 1 }, { t: T.xls, type: 'badge', k: 2 },
    ...[...Array(14)].map((_, i) => ({ t: T.ask[0] + i * .1, type: 'key' })), ...[...Array(10)].map((_, i) => ({ t: T.answer[0] + i * .1, type: 'key' })), { t: T.trophy, type: 'pop', k: 4, big: 1 }, { t: T.star, type: 'ding' },
    { t: T.swap[0], type: 'hop', k: 0 }, { t: T.swap[0] + .06, type: 'hop', k: 1 }, { t: T.swap[1], type: 'land', v: .3 }, { t: T.lock - .25, type: 'drop' }, { t: T.lock, type: 'slam' },
    { t: T.tidy, type: 'sharp' }, ...[0, 1, 2].map(i => ({ t: T.tidy + .25 + i * .125, type: 'pop', k: i })), ...[...Array(10)].map((_, i) => ({ t: T.run[0] + i * .18, type: 'dot', k: i })),
    ...STATIONS.map((_, k) => ({ t: T.curtain + k * .125, type: 'hop', k })), { t: T.title - .3, type: 'drop' }, { t: T.title + .25, type: 'titleLand' }, { t: T.leap[0], type: 'jump' }, { t: T.leap[1], type: 'land', v: .6 });

  // subjek kamera
  Object.assign(ctx.subj, {
    nota: () => at('nota', 180, 170, .03), calc: () => at('calc', 240, 220, .02), stok: () => at('stok', 170, 160, .02), kas: () => at('kas', 150, 190, .02),
    sari: () => sari.root.position.clone().add(V(0, .05, 0)), slump: () => V(-.30, .02, -.02),
    phone: () => at('phone', 150, 300, .02), phoneTop: () => at('phone', 150, 330, .02), wide: () => V(.85, 0, -.02),
    bayar: () => at('bayar', 130, 190, .02), payMid: () => at('bayar', 100, 300, .02).lerp(at('phone', 150, 400, .02), .5),
    env: () => env.root.position.clone(), struk: () => at('struk', 140, 220, .02), printer: () => PRN.clone().add(V(-.04, .03, .02)),
    offline: () => at('offline', 130, 170, .02), laporan: () => at('laporan', 180, 190, .02), ai: () => at('ai', 120, 180, .02), shift: () => at('shift', 150, 170, .02),
    title: () => BIG.c.clone().add(V(0, .02, -.01)),
    final: () => V(.12, 0, .2),
  });

  // ── per frame ──
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), one = V(1, 1, 1), hide = V(1e-4, 1e-4, 1e-4), far = V(0, -1, 0);
  const typed = (t, [a, b], n) => Math.round(clamp((t - a) / (b - a)) * n);
  return t => {
    const tidy = t >= T.tidy;
    // ── kartu sisi manual ──
    { let disp = '0', err = 0, k = -1;
      if (t >= T.keys[0] && t < T.err) { const i = Math.floor((t - T.keys[0]) / .25); disp = ['1', '12', '12.5', '12.50', '12.500', '+8', '+8.0', '+8.00'][Math.min(7, i)]; k = (i * 5) % 16; }
      else if (t >= T.err) { disp = tidy ? '33.000' : 'ERROR'; err = tidy ? 0 : 1; }
      re('calc', drawCalc, { disp, err, k }); }
    re('stok', drawStok, { empty: t >= T.habis - .05 ? 1 : 0, fixed: tidy ? 1 : 0 });
    re('kas', drawKas, { show: t >= T.selisih ? 1 : 0, fixed: tidy ? 1 : 0 });
    // ── HP ──
    { let st;
      if (t < T.ding) st = { mode: 'off' };
      else if (t < T.splash) st = { mode: 'ding' };
      else if (t < T.kasirUI) st = { mode: 'splash' };
      else { const cart = []; if (t >= T.cup[1]) cart.push(['Kopi Susu', 18000]); if (t >= T.tap2 + .1) cart.push(['Roti Bakar', 15000]);
        const tot = t < T.total[0] ? (t >= T.cup[1] ? 18000 : 0) : 18000 + 15000 * Math.round(eo(seg(t, ...T.total)) * 6) / 6;
        const press = t >= T.tap1 - .05 && t < T.tap1 + .25 ? 0 : t >= T.tap2 - .05 && t < T.tap2 + .25 ? 2 : -1;
        st = { mode: 'kasir', cart, total: tot, press, cupOut: t >= T.cup[0] && t < T.cup[1] + .3 ? 1 : 0, pay: t >= T.payBtn && t < T.lunas ? 1 : 0, paid: t >= T.lunas && t < T.tidy - .2 ? 1 : 0 }; }
      re('phone', phone, st); }
    re('bayar', drawBayar, { qris: t >= T.qris ? 1 : 0, qr3d: t >= T.qrRise[0] && t < T.qrDown + .5 ? 1 : 0, paid: t >= T.lunas ? 1 : 0 });
    re('struk', drawWA, { banner: t >= T.banner && t < 39.2 ? Math.round(Math.min(1, eo(seg(t, T.banner, T.banner + .25))) * (1 - seg(t, 38.9, 39.2)) * 12) / 12 : 0, receipt: t >= T.receipt ? 1 : 0 });
    re('offline', drawOffline, { off: t >= T.off && t < T.sync ? 1 : 0, sync: t >= T.sync ? 1 : 0, n: t >= T.sync + .3 ? 0 : T.orders.filter(x => t >= x + .25).length });
    re('laporan', drawLaporan, { p: Math.round(eo(seg(t, ...T.nums)) * 16) / 16 });
    re('ai', drawAI, { q: typed(t, T.ask, 27), a: typed(t, T.answer, 18) });
    re('shift', drawShift, { act: t >= T.swap[1] - .1 ? 1 : 0 });

    // ── nota: hujan, menimbun Bu Sari, terbang saat ia muncul, lalu berserakan; di akhir jadi kubus data ──
    for (let k = 0; k < NS; k++) { const s = SH[k]; let p, rot = s.rot, sc = 1, tl = s.tilt;
      if (t < s.t0) { sheets.setMatrixAt(k, m4.compose(far, q, hide)); continue; }
      const f = seg(t, s.t0, s.t0 + .5);
      if (f < 1) { p = s.land.clone(); p.y += .5 * (1 - ei(f)); p.x += .04 * Math.sin(f * 7 + k); rot += f * 3; tl += Math.sin(f * 9) * .4; }
      else if (t < T.dig) p = s.land.clone();
      else { const g = eo(seg(t, T.dig, T.dig + .7)); p = s.land.clone().lerp(s.rest, g); p.y += .12 * arc(seg(t, T.dig, T.dig + .7)); rot += g * 2; tl *= (1 - g) * .3; }
      if (t >= T.tidy) sc = 1 - ss(seg(t, T.tidy + k * .01, T.tidy + .3 + k * .01));
      q.setFromEuler(new THREE.Euler(tl, rot, 0)); sheets.setMatrixAt(k, m4.compose(p, q, one.clone().multiplyScalar(Math.max(1e-4, sc)))); }
    sheets.instanceMatrix.needsUpdate = true; q.identity();
    tent.scale.setScalar(Math.max(.001, 1 - ss(seg(t, T.tidy, T.tidy + .3))));

    // ── Bu Sari ──
    { const h = hops(t, sariHops, P_NOTA); const pos = h.pos.clone();
      const buried = t >= T.buried - .05 && t < T.dig, popUp = pop(t, T.dig - .02, .4, .03);
      let sq = squash(t, h.lands, h.takeoffs, h.air), yaw = .1, tiltX = 0;
      if (t < T.buried) sq *= 1 - .1 * Math.sin(t * 9) * seg(t, .2, .8);
      if (buried) sq *= .5;
      if (t >= T.dig && t < T.dig + .5) sq *= popUp.sq;
      const typing = t >= T.keys[0] && t < T.toStok[0] ? (Math.floor(t * 8) % 2 ? .93 : 1) : 1;
      const slump = t >= T.slump && t < T.look ? ss(seg(t, T.slump, T.slump + .4)) : 0;
      sq *= typing * (1 - .18 * slump); tiltX = .35 * slump;
      if (h.dir && h.air !== null) yaw = Math.atan2(h.dir.x, h.dir.z) * .5;
      else if (t >= T.look && t < T.toPhone[0][0]) yaw = lerp(.1, .9, eo(seg(t, T.look, T.look + .25)));
      else if (t >= T.toCalc[1] && t < T.toStok[0]) yaw = .5;
      // menunggu di beat setiap stasiun
      const W = STATION_T.map((s, i) => [s - .4, (T.hops[i] || [T.leap[0]])[0] - .1]);
      let bb = { y: 0, sq: 1 }; for (const [a, b] of W) if (t > a && t < b) bb = beatBounce(t, a, b, .012);
      if (t > T.leap[1] + .3) bb = beatBounce(t, T.leap[1] + .3, DUR, .014);
      if (t > T.toKas[1] + .2 && t < T.slump) bb = beatBounce(t, T.toKas[1] + .2, T.slump, .006);
      pos.y += bb.y + (t >= T.dig && t < T.dig + .4 ? popUp.y : 0);
      sari.set({ pos, yaw, sq: Math.max(.2, sq * bb.sq), tiltX, vis: true });
      sari.blink(t % 2.4 < .12 || (t > T.err && t < T.err + .3) || (t > T.selisih && t < T.selisih + .4) || buried); }

    // ── antrean pelanggan di kalkulator (tidak sabar), lalu senang di akhir ──
    guests.forEach((g, k) => { const pos = Q_POS[k].clone(); let bb = beatBounce(t, 6.0 + k * .125, T.tidy, .008 + .004 * (k % 2), k * .17);
      if (t >= T.tidy + .25 + k * .125) { const pp = pop(t, T.tidy + .25 + k * .125, .4, .05); bb = { y: pp.y, sq: pp.sq }; }
      if (t > T.curtain) bb = beatBounce(t, T.curtain + k * .125, DUR, .012);
      pos.y += bb.y; g.set({ pos, yaw: t < T.tidy ? -1.2 : .2, sq: bb.sq, tiltZ: t < T.tidy ? .06 * Math.sin(t * 6 + k) : 0, vis: true });
      g.blink((t + k * .7) % 2.2 < .12); });
    // antre pill
    { const a0 = 7.0, a1 = 10.2, p = back(seg(t, a0, a0 + .25), 2.2); antre.visible = t >= a0 && t < a1; antre.scale.setScalar(Math.max(.001, p * (1 - ss(seg(t, a1 - .3, a1))))); antre.position.copy(Q_POS[1]).add(V(0, .13, 0)); antre.face(ctx.camera); }

    // ── silang merah di rak stok ──
    { const p = t < T.habis ? 0 : back(seg(t, T.habis - .05, T.habis + .2), 2.2), y = t < T.habis ? .3 * (1 - ei(seg(t, T.habis - .25, T.habis))) : 0, fade = 1 - ss(seg(t, T.tidy, T.tidy + .3));
      xr.set({ pos: at('stok', 196, 132, TOP + .002 + y), hinge: 0, e: 1, scale: Math.max(.001, (t >= T.habis - .25 ? Math.max(.5, p) : 0) * fade), vis: t >= T.habis - .25 && fade > .01 }); }
    // centang hijau di sisi manual saat dirapikan
    [['stok', 196, 132], ['kas', 250, 250], ['calc', 140, 140]].forEach(([n, u, v], i) => { const p = pop(t, T.tidy + .25 + i * .125, .35, .03);
      ticks[i].set({ pos: at(n, u, v, TOP + .002 + p.y), hinge: 0, e: p.e, sq: p.sq, scale: t >= T.tidy + .25 + i * .125 ? 1 : 0, vis: t >= T.tidy + .25 + i * .125 }); });

    // ── pembeli di HP ──
    { const p = pop(t, 24.2, .4, .04); let bb = beatBounce(t, 24.7, DUR, .008, .2);
      if (t >= T.lunas && t < T.lunas + .5) { const j = pop(t, T.lunas, .45, .05); bb = { y: j.y, sq: j.sq }; }
      buyer.set({ pos: P_BUYER.clone().add(V(0, p.y + bb.y, 0)), e: p.e, hinge: p.hinge, sq: p.sq * bb.sq, yaw: -.35, vis: t >= 24.2 }); buyer.blink((t + .4) % 2.6 < .12); }
    // ── cangkir kopi: pop dari tile → hop ke keranjang → rebah jadi stiker ──
    { const from = at('phone', 85, 150, PH), to = at('phone', 150, 420, PH), p = pop(t, T.cup[0], .3, .02), h = hops(t, [{ t0: T.cup[0] + .25, t1: T.cup[1], from, to, h: .06 }], from);
      const flat = ss(seg(t, T.cup[1] + .05, T.cup[1] + .3));
      cup.set({ pos: h.pos.clone().add(V(0, p.y, 0)), e: Math.min(p.e, 1 - .9 * flat), hinge: Math.min(p.hinge, 1 - flat), sq: p.sq * squash(t, h.lands, h.takeoffs, h.air), vis: t >= T.cup[0] && t < T.cup[1] + .32, yaw: 0 }); }

    // ── QR naik dari kartu bayar (UI rises), kubus pembayaran lari ke HP ──
    { const base = at('bayar', 0, 0, TOP);
      QR.forEach(([i, j], k) => { const r = Math.hypot(i - 10, j - 10) / 14, up = back(seg(t, T.qrRise[0] + r * .4, T.qrRise[0] + r * .4 + .3), 1.6) * (1 - ss(seg(t, T.qrDown, T.qrDown + .4)));
        if (up <= .001) { QRM.setMatrixAt(k, m4.compose(far, q, hide)); return; }
        const p = at('bayar', QX + (i + .5) * QS, QY + (j + .5) * QS, TOP), hgt = .0012 + .009 * up; p.y += hgt / 2;
        q.setFromAxisAngle(YAX, CARDS.bayar.yaw); QRM.setMatrixAt(k, m4.compose(p, q, V(QS / 1000 * .96, hgt, QS / 1000 * .96))); });
      QRM.instanceMatrix.needsUpdate = true; q.identity(); }
    // ── kubus data: bayar → HP, antrean offline, sinkron ke laporan, nota → laporan di akhir ──
    { let k = 0; const put = (p, s) => { cubes.setMatrixAt(k++, m4.compose(p || far, q, p ? one.clone().multiplyScalar(Math.max(1e-4, s)) : hide)); };
      const A = at('bayar', 90, 300, .01), B = at('phone', 150, 470, PH + .01);
      for (let i = 0; i < 8; i++) { const a = T.payRun[0] + i * .1, u = seg(t, a, a + .5); if (t > a && t < a + .55) { const p = A.clone().lerp(B, eio(u)); p.y += .06 * arc(u); put(p, Math.min(seg(t, a, a + .08), 1 - seg(t, a + .45, a + .55))); } else put(null); }
      const OUT = at('offline', 263, 160, TOP), LP = at('laporan', 140, 200, TOP + .01);
      T.orders.forEach((o, i) => { let p = null, s = 0;
        if (t > o && t < T.syncRun[0] + i * .12 + .9) { const pp = pop(t, o, .3, .03); p = OUT.clone().add(V((i - 1) * .022, .008 + i * .0 + pp.y, 0)); s = Math.max(.01, pp.e); }
        const a = T.syncRun[0] + i * .12; if (t > a) { const u = seg(t, a, a + .9); p = OUT.clone().add(V((i - 1) * .022, .008, 0)).lerp(LP, eio(u)); p.y += .18 * arc(u); s = 1 - ss(seg(t, a + .75, a + .9)); }
        put(p, s); });
      for (let i = 0; i < NS; i += 1) { if (k >= CUBES) break; const a = T.run[0] + i * .06, u = seg(t, a, a + 1.0);
        if (t > a && t < a + 1.05) { const p = SH[i].rest.clone().lerp(LP, eio(u)); p.y += (.35 + hash(i) * .2) * arc(u); put(p, Math.min(seg(t, a, a + .1), 1 - seg(t, a + .9, a + 1.05)) * .9); } else put(null); }
      while (k < CUBES) put(null);
      cubes.instanceMatrix.needsUpdate = true; }

    // ── amplop struk terbang dari HP ke kartu chat, mengetuk dua kali ──
    { const A = at('phone', 150, 300, PH + .02), B = at('struk', 120, 60, PH + .05), P0 = pop(t, T.envFly[0] - .25, .3, .03), f = seg(t, ...T.envFly);
      let pos = A.clone(); pos.y += P0.y; if (t >= T.envFly[0]) { pos = A.clone().lerp(B, eio(f)); pos.y += .2 * arc(f); }
      for (const tp of T.taps) { const d = t - tp; if (d > 0 && d < .2) pos.y -= .03 * Math.sin(Math.PI * d / .2); }
      const gone = ss(seg(t, T.banner, T.banner + .3));
      env.set({ pos, e: P0.e, hinge: P0.hinge, sq: P0.sq, tiltZ: f > 0 && f < 1 ? .3 * Math.sin(f * Math.PI) : 0, scale: 1 - gone, vis: t >= T.envFly[0] - .25 && gone < 1, yaw: -.2 }); }
    // ── printer: LED biru berkedip, struk keluar ──
    led.material.emissiveIntensity = t > 33 && Math.floor(t * 2) % 2 === 0 ? 1.4 : .15;
    { const p = ss(seg(t, ...T.print)); receiptG.visible = p > .001; receiptG.scale.set(1, 1, Math.max(.001, p)); printer.position.x = PRN.x + (t > T.print[0] && t < T.print[1] ? .0012 * Math.sin(t * 90) : 0); }

    // ── grafik laporan: batang tumbuh rata di kartu (dibaca dari atas) ──
    BARS.forEach((L, i) => { const g = back(seg(t, T.bars[0] + i * .125, T.bars[0] + i * .125 + .35), 1.6), len = Math.max(.0005, L / 1000 * g);
      const p = at('laporan', 44 + i * 32, 280 - L * g / 2, TOP + .004); q.setFromAxisAngle(YAX, CARDS.laporan.yaw); BARM.setMatrixAt(i, m4.compose(p, q, V(.022, .008, len))); });
    BARM.instanceMatrix.needsUpdate = true; q.identity();
    for (const [m, t0, u] of [[pdf, T.pdf, 330], [xls, T.xls, 400]]) { const p = back(seg(t, t0, t0 + .25), 2.2); m.visible = t >= t0 && t < 52.0; m.scale.setScalar(Math.max(.001, p * (1 - ss(seg(t, 51.7, 52.0))))); m.position.copy(at('laporan', u, 282, .03)); m.face(ctx.camera); }

    // ── piala kopi dan bintang di kartu AI ──
    { const p = pop(t, T.trophy, .45, .05), bb = beatBounce(t, T.trophy + .6, DUR, .01);
      trophy.set({ pos: at('ai', 262, 250, TOP).add(V(0, p.y + bb.y, 0)), e: p.e, hinge: p.hinge, sq: p.sq * bb.sq, yaw: -.3, vis: t >= T.trophy }); trophy.blink((t + .9) % 2.3 < .12);
      const s = pop(t, T.star, .4, .02); star.set({ pos: at('ai', 262, 250, TOP).add(V(0, .085 + .006 * Math.sin(t * 4), 0)), e: s.e, hinge: s.hinge, sq: s.sq, spinZ: 0, yaw: t * 1.5, vis: t >= T.star }); }

    // ── dua kasir bertukar shift, gembok jatuh di antara Toko A dan Toko B ──
    { const sw = [{ t0: T.swap[0], t1: T.swap[1], from: RINA[0], to: RINA[1], h: .08 }], sw2 = [{ t0: T.swap[0] + .06, t1: T.swap[1] + .06, from: RINA[1], to: RINA[0], h: .12 }];
      const pr = pop(t, 58.3, .4, .04), pd = pop(t, 58.45, .4, .04);
      const hr = hops(t, sw, RINA[0]), hd = hops(t, sw2, RINA[1]);
      const br = t > 58.8 ? beatBounce(t, 58.8, DUR, .008) : { y: 0, sq: 1 }, bd = t > 58.9 ? beatBounce(t, 58.9, DUR, .008, .25) : { y: 0, sq: 1 };
      rina.set({ pos: hr.pos.clone().add(V(0, pr.y + (hr.air === null ? br.y : 0), 0)), e: pr.e, hinge: pr.hinge, sq: pr.sq * squash(t, hr.lands, hr.takeoffs, hr.air) * br.sq, yaw: -.5, vis: t >= 58.3 });
      dodi.set({ pos: hd.pos.clone().add(V(0, pd.y + (hd.air === null ? bd.y : 0), 0)), e: pd.e, hinge: pd.hinge, sq: pd.sq * squash(t, hd.lands, hd.takeoffs, hd.air) * bd.sq, yaw: -.5, vis: t >= 58.45 });
      rina.blink((t + .2) % 2.0 < .12); dodi.blink((t + 1.1) % 2.2 < .12);
      const down = ei(seg(t, T.lock - .25, T.lock)), d = t - T.lock, lsq = d > 0 && d < .22 ? 1 - .3 * Math.sin(Math.PI * d / .22) * (1 - d / .22) : 1;
      lock.set({ pos: at('shift', 150, 236, TOP).add(V(0, .4 * (1 - down), 0)), sq: lsq, yaw: -.1, vis: t >= T.lock - .25 }); }

    // ── badge ──
    for (const b of badges) { const p = back(seg(t, b.t0, b.t0 + .25), 2.2); b.m.visible = t >= b.t0 && t < b.t0 + 3.4; b.m.scale.setScalar(Math.max(.001, p * (1 - ss(seg(t, b.t0 + 3.1, b.t0 + 3.4))))); b.m.position.copy(b.p); b.m.face(ctx.camera); }
    // ── rute: digambar 22–23.2, menyala tiap kali data lewat dan di curtain call ──
    routeIdx.forEach((k, j) => { const a = T.route[0] + j / routeIdx.length * (T.route[1] - T.route[0]), s = back(seg(t, a, a + .15), 2);
      routeMesh.setMatrixAt(j, m4.compose(rpts[k], q, one.clone().multiplyScalar(Math.max(1e-4, s)))); });
    routeMesh.instanceMatrix.needsUpdate = true;
    routeMesh.material.emissiveIntensity = .5 * Math.max(0, 1 - Math.abs(t - 23.0) / .8, 1 - Math.abs(t - 45.3) / .8, 1 - Math.abs(t - (T.curtain + .6)) / 1.2);

    // ── curtain call: tiap kartu hop sekali dari kiri ke kanan; judul jatuh ──
    STATIONS.forEach((g, k) => { const d = t - (T.curtain + k * .125); g.position.y = d > 0 && d < .45 ? .03 * arc(d / .45) : 0; });
    cd.phone.position.x = CARDS.phone.c.x + (t > T.ding && t < T.ding + .3 ? .003 * Math.sin((t - T.ding) * 60) * (1 - (t - T.ding) / .3) : 0);
    { const td = T.title - .3, land = T.title + .25, p = seg(t, td, land), d = t - land;
      bigTitle.visible = t >= td; bigTitle.position.y = (1 - ei(p)) * .7 + (d > 0 && d < .35 ? .012 * Math.sin(Math.PI * d / .35) * (1 - d / .35) : 0);
      const sq = d > 0 && d < .2 ? 1 - .25 * Math.sin(Math.PI * d / .2) : 1; bigTitle.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq)); }

    // ── cincin ──
    rings.forEach(({ m, t: r, n }) => { const d = t - r, on = d > 0 && d < 1.1; m.visible = on; if (on) { const c0 = n ? CARDS[n].c : BIG.c; m.position.set(c0.x, .0006, c0.z); m.scale.setScalar(.2 + d * .55); m.material.opacity = .55 * (1 - d / 1.1); } });
    ctx.fx.flash = .12 * Math.max(0, 1 - Math.abs(t - T.splash) / .25);
  };
}
