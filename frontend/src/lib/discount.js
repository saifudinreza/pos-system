// Diskon per transaksi (#94). Harus sama persis dengan hitungan backend:
// PPN dari (subtotal - diskon), dibulatkan ke rupiah penuh.

/**
 * Baca isian diskon. value = teks persis yang diketik, tidak pernah dibersihkan
 * diam-diam: "5000,50" tidak boleh menjadi 500050.
 *
 * @param {{type: "amount"|"percent", value: string|number}|null} discount
 * @returns {{number: number, error: string}}
 */
export function parseDiscount(discount) {
  const text = String(discount?.value ?? "").trim();
  if (!text) return { number: 0, error: "" };

  if (discount.type === "percent") {
    if (!/^\d+([.,]\d{0,2})?$/.test(text)) {
      return { number: 0, error: "Diskon persen hanya angka, paling banyak 2 angka di belakang koma." };
    }
    const number = Number(text.replace(",", "."));
    return number > 100 ? { number: 0, error: "Diskon persen maksimal 100." } : { number, error: "" };
  }

  return /^\d+$/.test(text)
    ? { number: Number(text), error: "" }
    : { number: 0, error: "Diskon Rupiah harus angka bulat, tanpa titik atau koma." };
}

/**
 * Diskon yang bermasalah tidak dipotong diam-diam: dihitung 0 dan
 * discountError terisi, kasir tidak bisa membayar sampai diperbaiki.
 */
export function orderTotals(subtotal, discount, rate) {
  const parsed = parseDiscount(discount);
  let amount = discount?.type === "percent"
    ? Math.min(Math.round((subtotal * parsed.number) / 100), Math.floor(subtotal))
    : parsed.number;
  let discountError = parsed.error;
  if (!discountError && amount > subtotal) discountError = "Diskon melebihi subtotal.";
  if (discountError) amount = 0;

  const tax = Math.round((subtotal - amount) * rate);
  return { discount: amount, discountError, tax, total: subtotal - amount + tax };
}
