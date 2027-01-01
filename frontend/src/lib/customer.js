// Batas kolom pelanggan, sama dengan validasi backend.
export const PHONE_MAX = 20;
export const NOTES_MAX = 500;

/** @returns {string} pesan kesalahan, "" kalau boleh dibayar */
export function customerError(phone, notes) {
  const value = (phone ?? "").trim();
  const digits = value.replace(/\D/g, "").length;
  if (value && (value.length > PHONE_MAX || !/^\+?[\d\s.()-]+$/.test(value) || digits < 8 || digits > 15)) {
    return "Nomor HP pelanggan tidak valid. Isi 8 sampai 15 angka, atau kosongkan.";
  }
  if ((notes ?? "").length > NOTES_MAX) return `Catatan pesanan maksimal ${NOTES_MAX} karakter.`;
  return "";
}
