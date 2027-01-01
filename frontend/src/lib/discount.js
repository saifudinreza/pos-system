// Diskon per transaksi (#94). Harus sama persis dengan hitungan backend:
// PPN dari (subtotal - diskon), dibulatkan ke rupiah penuh.

/**
 * @param {{type: "amount"|"percent", value: number}|null} discount
 * @returns {number} diskon dalam rupiah penuh, 0 sampai subtotal
 */
export function discountAmount(subtotal, discount) {
  const value = Math.max(0, Number(discount?.value) || 0);
  const raw = discount?.type === "percent"
    ? Math.round((subtotal * Math.min(value, 100)) / 100)
    : Math.floor(value);
  return Math.min(raw, Math.floor(subtotal));
}

export function orderTotals(subtotal, discount, rate) {
  const amount = discountAmount(subtotal, discount);
  const tax = Math.round((subtotal - amount) * rate);
  return { discount: amount, tax, total: subtotal - amount + tax };
}
