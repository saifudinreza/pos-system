// ============================================================
// cartStore.js, Global state untuk keranjang belanja kasir
//
// Analogi: Ini seperti "nampan" di kasir restoran,
// kasir menaruh produk yang dipesan ke nampan,
// bisa tambah/kurangi/hapus, dan di akhir langsung checkout.
//
// Keranjang ini dipakai di halaman Kasir (/kasir),
// kasir klik produk → masuk keranjang → checkout → order terbuat
//
// Relasi:
//   - cartStore → dipakai langsung oleh halaman /kasir (grid produk, keranjang,
//     modal bayar) dan /dashboard, semua komponen sudah di-inline di halaman
//   - setelah checkout sukses, keranjang dikosongkan (clearCart)
//
// Rumus harga:
//   subtotal = Σ (item.price × item.quantity)
//   diskon   = rupiah penuh, 0 sampai subtotal; isian salah tidak dipotong (lib/discount.js)
//   tax      = Math.round((subtotal - diskon) × tarif PPN toko), tarif 0 kalau toko bukan PKP
//   total    = subtotal - diskon + tax
// ============================================================

import { create } from "zustand";
import useAuthStore from "@/stores/authStore";
import { EMPTY_CART, cartKey, loadCart, reconcileCart, saveCart } from "@/lib/cartStorage";
import { orderTotals } from "@/lib/discount";

// Tarif PPN toko dari /me. 0 itu sah (toko bukan PKP), jadi pakai ??, bukan ||.
const DEFAULT_TAX_RATE = 0.11;

/**
 * Selama kiriman kasbon belum dijawab server, perubahan keranjang ditanyakan
 * dulu. @returns {boolean} false = kasir batal mengubah
 */
export function confirmDropKasbon() {
  if (!useCartStore.getState().kasbonPending) return true;
  if (!window.confirm("Kasbon sebelumnya mungkin sudah tercatat. Cek menu Pesanan dulu. Tetap lanjutkan?")) return false;
  useCartStore.setState({ kasbonPending: null });
  return true;
}

// Klik kedua dari klik ganda jatuh di tempat baris yang baru dihapus: diabaikan
const DOUBLE_CLICK_MS = 400;
const justRemoved = (undo) => !!undo && performance.now() - undo.at < DOUBLE_CLICK_MS;

// Hanya baris yang bergeser ke posisi itu (atau di atasnya, kalau yang dihapus
// paling bawah). Baris lain tetap bisa ditekan, mis. setelah mengetik jumlah 0.
function doubleTapped({ items, undo }, productId) {
  if (!justRemoved(undo)) return false;
  const index = items.findIndex((i) => i.product_id === productId);
  return index === undo.index || index === undo.index - 1;
}

// Buang satu baris dan catat supaya bisa diurungkan. Diskon hanya dicatat kalau
// keranjang jadi kosong, karena saat itulah diskon ikut hilang.
function takeOut(state, productId) {
  const index = state.items.findIndex((i) => i.product_id === productId);
  if (index < 0) return state;
  const items = state.items.filter((i) => i.product_id !== productId);
  return { items, undo: { item: state.items[index], index, discount: items.length ? null : state.discount, at: performance.now() } };
}

const useCartStore = create((set, get) => ({
  // ============================================================
  // STATE
  // ============================================================

  // Daftar item di keranjang
  // Format: [{ product_id, name, price, stock, image, quantity }]
  // Analogi: isi nampan, setiap produk adalah satu jenis makanan di nampan
  items: [],

  // Nomor HP pelanggan (struk WA) & catatan pesanan, ikut disimpan
  customerPhone: "",
  notes: "",
  setCustomerPhone: (customerPhone) => { if (confirmDropKasbon()) set({ customerPhone }); },
  setNotes: (notes) => { if (confirmDropKasbon()) set({ notes }); },

  // Kiriman kasbon yang belum dijawab: { signature, uuid }, signature = isi kirimannya
  kasbonPending: null,

  // Diskon transaksi: { type: "amount"|"percent", value } atau null
  discount: null,
  setDiscount: (discount) => { if (confirmDropKasbon()) set({ discount }); },

  // Baris yang terakhir dihapus: { item, index, discount, at }. Tidak disimpan.
  undo: null,

  // Kunci penyimpanan milik user yang sedang login, null = belum login
  owner: null,

  // ============================================================
  // COMPUTED (getter), dihitung dari items, bukan disimpan sendiri
  // ============================================================

  // Total sebelum pajak
  getSubtotal: () => {
    return get().items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  },

  getTaxRate: () => useAuthStore.getState().user?.tax_rate ?? DEFAULT_TAX_RATE,

  /** { discount, discountError, tax, total } dari isi keranjang saat ini */
  getTotals: () => orderTotals(get().getSubtotal(), get().discount, get().getTaxRate()),

  // Diskon dalam rupiah (persen sudah dihitung)
  getDiscount: () => get().getTotals().discount,

  // Pajak PPN, dibulatkan ke rupiah penuh (sama dengan backend)
  getTax: () => get().getTotals().tax,

  // Total akhir yang harus dibayar
  getTotal: () => get().getTotals().total,

  // Jumlah total item (sum quantity, bukan sum jenis produk)
  // Analogi: total lembar nota, bukan total jenis barang
  getTotalItems: () => {
    return get().items.reduce((sum, item) => sum + item.quantity, 0);
  },

  // ============================================================
  // ACTIONS
  // ============================================================

  // --- TAMBAH PRODUK KE KERANJANG ---
  // Analogi: kasir klik produk di layar → masuk ke nampan
  // Jika produk sudah ada → tambah quantity (bukan buat item baru)
  // Jika stok tidak cukup → tidak ditambah
  //
  // @param {{ id, name, price, stock, image, ... }} product
  addItem: (product) => {
    if (!confirmDropKasbon()) return false;
    // Produk yang sama ditambahkan lagi, atau mulai dari keranjang kosong: tidak ada yang diurungkan
    const { undo, items } = get();
    if (undo && (!items.length || undo.item.product_id === product.id)) set({ undo: null });
    set((state) => {
      const existing = state.items.find((i) => i.product_id === product.id);

      if (existing) {
        // Produk sudah ada di keranjang → tambah quantity
        // Cek apakah stok masih cukup untuk tambah 1 lagi
        if (existing.quantity >= product.stock) {
          // Stok habis, tidak tambah (bisa tampilkan toast dari komponen pemanggil)
          return state;
        }
        return {
          items: state.items.map((i) =>
            i.product_id === product.id
              ? { ...i, quantity: i.quantity + 1 }
              : i
          ),
        };
      }

      // Produk belum ada → tambah sebagai item baru dengan quantity 1
      return {
        items: [
          ...state.items,
          {
            product_id: product.id,
            name:       product.name,
            price:      parseFloat(product.price),   // Pastikan number, bukan string
            stock:      product.stock,
            image:      product.image,
            quantity:   1,
          },
        ],
      };
    });
  },

  // --- KURANGI QUANTITY ITEM ---
  // Jika quantity jadi 0 setelah dikurangi, item dihapus dari keranjang
  // Analogi: kasir kembalikan satu porsi dari nampan ke dapur
  removeItem: (productId) => {
    if (doubleTapped(get(), productId) || !confirmDropKasbon()) return;
    set((state) => {
      const item = state.items.find((i) => i.product_id === productId);
      if (!item) return state;

      if (item.quantity <= 1) {
        // Quantity sudah 1, dikurangi lagi → hapus item
        return takeOut(state, productId);
      }

      return {
        items: state.items.map((i) =>
          i.product_id === productId
            ? { ...i, quantity: i.quantity - 1 }
            : i
        ),
      };
    });
  },

  // --- HAPUS ITEM DARI KERANJANG (langsung, apapun quantity-nya) ---
  deleteItem: (productId) => {
    if (doubleTapped(get(), productId) || !confirmDropKasbon()) return;
    set((state) => takeOut(state, productId));
  },

  // --- URUNGKAN HAPUS ---
  // Baris kembali ke posisi semula; jumlah & harga dicocokkan dengan katalog
  // di perangkat. @returns {string} pesan untuk kasir, kosong = tidak ada perubahan
  undoRemove: (catalog) => {
    const { undo } = get();
    // "Urungkan" bisa muncul tepat di bawah klik kedua
    if (!undo || justRemoved(undo) || !confirmDropKasbon()) return "";
    const { items: [item], notice } = catalog ? reconcileCart([undo.item], catalog) : { items: [undo.item], notice: "" };
    set((state) => ({
      undo: null,
      ...(item && {
        items: [...state.items.slice(0, undo.index), item, ...state.items.slice(undo.index)],
        discount: state.discount ?? undo.discount,
      }),
    }));
    return notice;
  },

  // --- UPDATE QUANTITY MANUAL ---
  // Dipanggil saat kasir ketik angka quantity langsung
  // @param {number} productId
  // @param {number} quantity, harus > 0 dan <= stock
  setQuantity: (productId, quantity) => {
    if (quantity <= 0) {
      get().deleteItem(productId);
      return;
    }
    if (!confirmDropKasbon()) return;

    set((state) => ({
      items: state.items.map((i) => {
        if (i.product_id !== productId) return i;
        const validQty = Math.min(quantity, i.stock);  // Tidak boleh melebihi stok
        return { ...i, quantity: validQty };
      }),
    }));
  },

  // --- KOSONGKAN KERANJANG ---
  // Dipanggil setelah checkout berhasil, bersihkan nampan untuk pelanggan berikutnya
  clearCart: () => { if (confirmDropKasbon()) set({ items: [], discount: null, undo: null }); },

  // --- FORMAT ITEMS UNTUK DIKIRIM KE API ---
  // Backend butuh format: [{ product_id, quantity }]
  // Analogi: mengubah "isi nampan" jadi "daftar pesanan" untuk dapur
  getOrderPayload: () => {
    return get().items.map((i) => ({
      product_id: i.product_id,
      quantity:   i.quantity,
    }));
  },
}));

// Ganti akun atau logout → isi keranjang diganti dengan milik akun tersebut
function switchOwner(user) {
  const owner = cartKey(user);
  if (owner === useCartStore.getState().owner) return;
  useCartStore.setState({ owner, ...(owner ? loadCart(owner) : EMPTY_CART) });
}
useAuthStore.subscribe((state) => switchOwner(state.user));
switchOwner(useAuthStore.getState().user);

useCartStore.subscribe((state, prev) => {
  // Item terakhir dihapus: diskon ikut hilang, tidak menempel ke pesanan berikutnya
  if (!state.items.length && state.discount) {
    useCartStore.setState({ discount: null });
    return;
  }
  if (state.owner && state.owner === prev.owner) saveCart(state.owner, state);
});

export default useCartStore;
