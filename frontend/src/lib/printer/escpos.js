/**
 * escpos, Susun struk jadi byte ESC/POS untuk printer thermal 58/80mm.
 *
 * Printer thermal murah hanya mengerti teks ASCII (code page bawaan), jadi
 * semua karakter di luar ASCII diganti (mis. "×" → "x", spasi non-breaking
 * dari Intl → spasi biasa).
 */

const ESC = 0x1b;
const GS  = 0x1d;

const CMD = {
  init:        [ESC, 0x40],
  alignLeft:   [ESC, 0x61, 0x00],
  alignCenter: [ESC, 0x61, 0x01],
  boldOn:      [ESC, 0x45, 0x01],
  boldOff:     [ESC, 0x45, 0x00],
  bigOn:       [GS, 0x21, 0x11], // lebar & tinggi ganda
  bigOff:      [GS, 0x21, 0x00],
  feed:        (n) => [ESC, 0x64, n],
  cut:         [GS, 0x56, 0x42, 0x00], // potong sebagian (diabaikan printer tanpa cutter)
};

/** Lebar karakter per baris: 58mm = 32, 80mm = 48 (font A). */
export const PAPER_WIDTHS = { 58: 32, 80: 48 };

const toAscii = (s) =>
  String(s ?? "")
    .replace(/[  ]/g, " ")
    .replace(/×/g, "x")
    .replace(/[–—]/g, "-")
    .normalize("NFKD")
    .replace(/[^\x20-\x7e]/g, "");

const rupiah = (n) => "Rp" + Math.round(Number(n) || 0).toLocaleString("id-ID").replace(/[  ]/g, "");

/** Kiri & kanan dalam satu baris; kalau tidak muat, kanan turun ke baris baru. */
const row = (left, right, width) => {
  const l = toAscii(left), r = toAscii(right);
  if (l.length + r.length + 1 > width) return `${l}\n${r.padStart(width)}`;
  return l + " ".repeat(width - l.length - r.length) + r;
};

/** Potong teks panjang jadi beberapa baris selebar kertas. */
const wrap = (text, width) => {
  const words = toAscii(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const w of words) {
    if (!line) line = w.slice(0, width);
    else if (line.length + 1 + w.length <= width) line += " " + w;
    else { lines.push(line); line = w.slice(0, width); }
  }
  if (line) lines.push(line);
  return lines.join("\n");
};

/**
 * buildReceiptBytes, data struk (bentuk sama dengan ReceiptModal) → Uint8Array.
 * @param {object} data  hasil buildReceipt() di halaman kasir
 * @param {number} paper 58 atau 80
 */
export function buildReceiptBytes(data, paper = 58) {
  const width = PAPER_WIDTHS[paper] ?? 32;
  const sep   = "-".repeat(width);
  const store = data.store_name ?? "SiKasirAI";
  const out   = [];
  const cmd   = (bytes) => out.push(...bytes);
  const text  = (s) => { for (const ch of toAscii(s) + "\n") out.push(ch.charCodeAt(0)); };
  const line  = (s) => { for (const ch of s + "\n") out.push(ch.charCodeAt(0)); };

  cmd(CMD.init);
  cmd(CMD.alignCenter);
  cmd(CMD.boldOn);
  line(wrap(store, width));
  cmd(CMD.boldOff);
  text("Struk Pembelian");
  cmd(CMD.alignLeft);
  line(sep);
  line(row("Order", data.order_number, width));
  if (data.pending_sync) line(wrap("(nomor sementara, belum tersinkron)", width));
  line(row("Kasir", data.kasir, width));
  line(row("Tgl", data.date, width));
  line(sep);

  for (const item of data.items ?? []) {
    line(wrap(item.name, width));
    line(row(`  ${item.quantity} x ${rupiah(item.price)}`, rupiah(item.price * item.quantity), width));
  }

  line(sep);
  line(row("Subtotal", rupiah(data.subtotal), width));
  line(row("PPN 11%", rupiah(data.tax), width));
  line(sep);
  cmd(CMD.boldOn);
  line(row("TOTAL", rupiah(data.total), width));
  cmd(CMD.boldOff);
  line(row(`Bayar (${data.payment_method})`, rupiah(data.cash), width));
  if (data.change > 0) line(row("Kembalian", rupiah(data.change), width));
  line(sep);

  cmd(CMD.alignCenter);
  line(wrap(`Terima kasih sudah berbelanja di ${store}!`, width));
  text("Sampai jumpa lagi.");
  cmd(CMD.feed(4));
  cmd(CMD.cut);

  return Uint8Array.from(out);
}

/** Uint8Array → base64 (untuk dikirim lewat bridge Capacitor). */
export function toBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}
