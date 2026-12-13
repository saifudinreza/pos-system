/**
 * native, Jembatan ke plugin printer di aplikasi Android (Capacitor).
 *
 * Aplikasi Android (folder mobile/) membuka sikasirai.com di WebView dan
 * menyuntikkan window.Capacitor. Di browser biasa objek itu tidak ada,
 * jadi semua fungsi di sini aman dipanggil di mana saja; cek dulu dengan
 * hasNativePrinter().
 *
 * Tidak memakai paket @capacitor/core: cukup bridge bawaan
 * (Capacitor.nativePromise), supaya bundle web tidak bertambah.
 */
import { buildReceiptBytes, toBase64 } from "./escpos";

const PLUGIN = "KasirPrinter";
const STORAGE_KEY = "kasirai_printer";

const cap = () => (typeof window !== "undefined" ? window.Capacitor : undefined);

/** true kalau berjalan di dalam aplikasi Android SiKasirAI. */
export const isNativeApp = () => !!cap()?.isNativePlatform?.();

/** true kalau plugin printer Bluetooth tersedia (aplikasi Android). */
export const hasNativePrinter = () =>
  isNativeApp() && !!cap()?.PluginHeaders?.some((h) => h.name === PLUGIN);

const call = (method, options = {}) => cap().nativePromise(PLUGIN, method, options);

/** Printer tersimpan di perangkat ini: { address, name, paper } atau null. */
export function getSavedPrinter() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || null;
  } catch {
    return null;
  }
}

export function savePrinter(printer) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(printer));
}

export function forgetPrinter() {
  localStorage.removeItem(STORAGE_KEY);
}

/** Daftar perangkat Bluetooth yang sudah di-pair di HP: [{ name, address }]. */
export async function listPairedPrinters() {
  const res = await call("listPaired");
  return res?.devices ?? [];
}

/** Cetak struk (data dari buildReceipt) ke printer tertentu. */
export async function printReceipt(printer, data) {
  const bytes = buildReceiptBytes(data, printer.paper ?? 58);
  await call("print", { address: printer.address, data: toBase64(bytes) });
}

/** Pesan error plugin → teks untuk kasir. */
export const printerErrorMessage = (err) =>
  err?.message || "Gagal mencetak struk. Coba lagi.";
