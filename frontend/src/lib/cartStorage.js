// Keranjang kasir yang bertahan setelah refresh (#79). Disimpan per toko dan
// user supaya tidak terbawa ke akun lain di perangkat yang sama. Hanya isi
// keranjang, nomor HP, dan catatan: jangan pernah token atau data pembayaran.

export const EMPTY_CART = { items: [], customerPhone: "", notes: "", discount: null, kasbonPending: null, undo: null };

export const cartKey = (user) => (user?.id ? `kasirai_cart:${user.tenant_id ?? 0}:${user.id}` : null);

export function loadCart(key) {
  try {
    const saved = JSON.parse(window.localStorage.getItem(key));
    if (Array.isArray(saved?.items)) return { ...EMPTY_CART, ...saved };
  } catch { /* penyimpanan diblokir atau isinya rusak */ }
  return EMPTY_CART;
}

/** @returns {boolean} false = tidak tersimpan (penyimpanan penuh atau diblokir) */
export function saveCart(key, { items, customerPhone, notes, discount, kasbonPending }) {
  try {
    if (!items.length && !customerPhone && !notes) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify({ items, customerPhone, notes, discount, kasbonPending }));
    return true;
  } catch {
    return false; // penuh atau diblokir: keranjang tetap jalan di memori
  }
}

export function removeCart(key) {
  try { window.localStorage.removeItem(key); } catch { /* abaikan */ }
}

/**
 * Cocokkan keranjang tersimpan dengan katalog: nama dan harga diperbarui,
 * jumlah dibatasi stok, produk yang hilang atau habis dibuang.
 * @returns {{ items: object[], removed: string[], notice: string }} notice kosong = tidak ada perubahan
 */
export function reconcileCart(items, products) {
  const byId = new Map(products.map((p) => [p.id, p]));
  const removed = [], reduced = [], repriced = [];
  const next = [];

  for (const item of items) {
    const product = byId.get(item.product_id);
    if (!product || product.stock <= 0) {
      removed.push(item.name);
      continue;
    }
    const price = parseFloat(product.price);
    const quantity = Math.min(item.quantity, product.stock);
    if (quantity < item.quantity) reduced.push(product.name);
    if (price !== item.price) repriced.push(product.name);
    next.push({ ...item, name: product.name, price, stock: product.stock, quantity });
  }

  const notice = [
    removed.length && `Dibuang dari keranjang (habis atau tidak dijual): ${removed.join(", ")}.`,
    reduced.length && `Jumlah disesuaikan dengan stok: ${reduced.join(", ")}.`,
    repriced.length && `Harga diperbarui: ${repriced.join(", ")}.`,
  ].filter(Boolean).join("\n");

  return { items: next, removed, notice };
}
