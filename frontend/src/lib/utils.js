// ============================================================
// utils.js, Kumpulan fungsi bantu (helper functions)
//
// Analogi: Ini seperti "kotak peralatan" di bengkel,
// berisi berbagai alat kecil yang sering dipakai di mana-mana.
// Daripada bawa palu ke setiap ruangan, simpan saja di satu kotak
// dan panggil saat dibutuhkan.
// ============================================================

// --- FORMAT UANG (IDR) ---
// Mengubah angka → string Rupiah yang rapi
// Contoh: 25000 → "Rp 25.000"
// Analogi: seperti mesin kasir yang otomatis tampilin format harga
export function formatCurrency(amount) {
  if (amount === null || amount === undefined) return "Rp 0";
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: 0,
  }).format(amount);
}

// --- SARAN UANG TUNAI ---
// Uang pas, lalu total dibulatkan ke atas ke kelipatan pecahan yang beredar
// (maksimal 6 tombol karena ada 5 pecahan).
export function cashSuggestions(total) {
  const rounded = [5000, 10000, 20000, 50000, 100000].map((p) => Math.ceil(total / p) * p);
  return [...new Set([total, ...rounded])];
}

// --- VALIDASI FORM PRODUK ---
// Dipakai halaman Produk & panel Kelola Produk di kasir. {} = lolos.
export function productErrors(form) {
  const errors = {};
  const empty = (v) => String(v ?? "").trim() === "";

  if (empty(form.name))        errors.name = "Nama produk wajib diisi.";
  if (empty(form.sku))         errors.sku = "SKU wajib diisi.";
  if (empty(form.category_id)) errors.category_id = "Kategori wajib dipilih.";

  const number = (key, label, { required, integer } = {}) => {
    if (empty(form[key]))                              { if (required) errors[key] = `${label} wajib diisi.`; }
    else if (Number(form[key]) < 0)                    errors[key] = `${label} tidak boleh negatif.`;
    else if (integer && !Number.isInteger(Number(form[key]))) errors[key] = `${label} harus bilangan bulat.`;
  };
  number("price", "Harga", { required: true });
  number("cost", "Harga modal");
  number("stock", "Stok", { required: true, integer: true });
  number("stock_alert", "Minimum stok", { integer: true });

  return errors;
}

// --- FORMAT TANGGAL ---
// Contoh: "2024-01-15T10:30:00Z" → "15 Jan 2024"
export function formatDate(dateString) {
  if (!dateString) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(dateString));
}

// --- FORMAT TANGGAL + JAM ---
// Contoh: "2024-01-15T10:30:00Z" → "15 Jan 2024, 17.30" (WIB)
// Backend juga mengirim teks yang SUDAH WIB ("05 Dec 2026 02:30" atau tanpa jam):
// angkanya tidak boleh digeser, jadi dibaca dan ditulis sama-sama sebagai UTC.
const BULAN_INGGRIS = { Mei: "May", Agu: "Aug", Okt: "Oct", Des: "Dec" };

export function formatDateTime(dateString) {
  if (!dateString) return "-";
  // new Date() tidak mengenal nama bulan Indonesia
  const text = String(dateString).replace(/\b(Mei|Agu|Okt|Des)\b/, (m) => BULAN_INGGRIS[m]);
  const wib = /^\d{1,2} [A-Za-z]{3} \d{4}( \d{2}:\d{2})?$/.exec(text);
  const hasTime = !wib || !!wib[1];
  const date = new Date(wib ? `${text} UTC` : text);
  // Tanggal tak terbaca: tampilkan apa adanya daripada halaman error
  if (Number.isNaN(date.getTime())) return String(dateString);
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    ...(hasTime ? { hour: "2-digit", minute: "2-digit" } : {}),
    timeZone: wib ? "UTC" : "Asia/Jakarta",
  }).format(date);
}

// --- TANGGAL LOKAL "YYYY-MM-DD" ---
// toISOString() memakai UTC: sebelum jam 07.00 WIB hasilnya masih kemarin.
export function toLocalDate(d = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// --- N HARI TERAKHIR (WIB) ---
// Laporan backend memakai tanggal WIB, jadi zona waktu perangkat tidak dipakai.
// lastDays(7) → ["2026-12-26", ..., "2027-01-01"], hari ini paling akhir
export function lastDays(n, now = Date.now()) {
  const DAY = 86400000;
  const wib = now + 7 * 3600000;
  return Array.from({ length: n }, (_, i) => new Date(wib - (n - 1 - i) * DAY).toISOString().slice(0, 10));
}

/** Lengkapi chart_data laporan harian: hari tanpa penjualan bernilai 0. */
export function fillDays(chartData, n, now) {
  const byDay = new Map((chartData ?? []).map((d) => [d.period, d]));
  return lastDays(n, now).map((period) => ({
    period,
    total_transactions: byDay.get(period)?.total_transactions ?? 0,
    total_revenue: byDay.get(period)?.total_revenue ?? 0,
    label: new Date(period).toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: "UTC" }),
  }));
}

// --- GABUNG CLASS TAILWIND ---
// Analogi: seperti tukang jahit yang pilih bahan, ambil yang ada, buang yang kosong
// Contoh: cn("text-red", isActive && "font-bold") → "text-red font-bold"
export function cn(...classes) {
  return classes.filter(Boolean).join(" ");
}

// --- STATUS ORDER → LABEL + WARNA ---
const PAYMENT_METHOD_LABELS = {
  cash: "Tunai", qris: "QRIS", bank_transfer: "Transfer Bank", credit_card: "Kartu Kredit",
  gopay: "GoPay", ovo: "OVO", shopeepay: "ShopeePay", echannel: "Mandiri Bill", cstore: "Minimarket",
  dana: "DANA", akulaku: "Akulaku", kredivo: "Kredivo", kasbon: "Kasbon", other: "Lainnya",
};

export const PAYMENT_METHODS = Object.keys(PAYMENT_METHOD_LABELS);

/** Nama metode bayar untuk ditampilkan. Nilai yang belum dikenal = "Lainnya". */
export function paymentMethodLabel(method) {
  return PAYMENT_METHOD_LABELS[method] ?? PAYMENT_METHOD_LABELS.other;
}

// Mengembalikan teks dan kelas warna Tailwind sesuai status order
// Analogi: seperti lampu sinyal lalu lintas, setiap warna punya arti
export function getOrderStatusConfig(status, kasbon) {
  // Kasbon tidak boleh tertulis "Lunas" selama masih ada utang
  if (status === "paid" && kasbon) {
    return kasbon.remaining > 0
      ? { label: `KASBON, sisa ${formatCurrency(kasbon.remaining)}`, color: "bg-yellow-100 text-yellow-800 border-yellow-300", badge: "yellow" }
      : { label: "KASBON, sudah dibayar", color: "bg-green-100 text-green-800 border-green-300", badge: "green" };
  }
  const map = {
    pending:   { label: "Menunggu Bayar", color: "bg-yellow-100 text-yellow-800 border-yellow-300" },
    paid:      { label: "Lunas",          color: "bg-green-100 text-green-800 border-green-300" },
    cancelled: { label: "Dibatalkan",     color: "bg-red-100 text-red-800 border-red-300" },
  };
  return map[status] ?? { label: status, color: "bg-gray-100 text-gray-800 border-gray-300" };
}

// --- STATUS TRANSAKSI → LABEL + WARNA ---
// Midtrans mengembalikan status berbeda dari status order
export function getTransactionStatusConfig(status) {
  const map = {
    pending:    { label: "Menunggu",   color: "bg-yellow-100 text-yellow-800 border-yellow-300" },
    settlement: { label: "Berhasil",   color: "bg-green-100 text-green-800 border-green-300" },
    expire:     { label: "Kadaluarsa", color: "bg-gray-100 text-gray-800 border-gray-300" },
    cancel:     { label: "Dibatalkan", color: "bg-red-100 text-red-800 border-red-300" },
    deny:       { label: "Ditolak",    color: "bg-red-100 text-red-800 border-red-300" },
  };
  return map[status] ?? { label: status, color: "bg-gray-100 text-gray-800 border-gray-300" };
}

// --- ROLE USER → LABEL ---
export function getRoleLabel(role) {
  const map = {
    admin:     "Admin",
    kasir:     "Kasir",
    user:      "Pelanggan",
    developer: "Developer",
  };
  return map[role] ?? role;
}

// --- EXTRACT PESAN ERROR DARI RESPONSE AXIOS ---
// Backend Laravel mengembalikan error dalam berbagai format,
// fungsi ini menyatukannya jadi satu string yang bisa ditampilkan
// Analogi: seperti penterjemah yang mengubah berbagai bahasa jadi satu bahasa
export function getErrorMessage(error) {
  // Validation error Laravel (422): { errors: { field: ["msg"] } }
  if (error?.response?.data?.errors) {
    const errors = error.response.data.errors;
    return Object.values(errors).flat().join(", ");
  }
  // Error biasa dengan message
  if (error?.response?.data?.message) {
    return error.response.data.message;
  }
  // Error jaringan axios (tidak ada respons dari server): jangan tampilkan
  // "Network Error" mentah ke pengguna.
  if (error?.isAxiosError && !error.response) {
    return "Tidak bisa terhubung ke server. Periksa koneksi internet lalu coba lagi.";
  }
  if (error?.message) {
    return error.message;
  }
  return "Terjadi kesalahan, coba lagi.";
}

// --- SINGKAT ANGKA BESAR ---
// Contoh: 2500000 → "2,5jt" | 150000 → "150rb"
export function compactNumber(num) {
  if (!num) return "0";
  if (num >= 1_000_000) return (num / 1_000_000).toFixed(1) + "jt";
  if (num >= 1_000)     return (num / 1_000).toFixed(0) + "rb";
  return String(num);
}

// --- BUAT QUERY STRING DARI OBJECT ---
// Analogi: seperti mengisi formulir pencarian, tiap field jadi bagian URL
// Contoh: { page: 1, search: "ayam" } → "?page=1&search=ayam"
// Nilai kosong (null, undefined, "") otomatis dibuang
export function buildQueryString(params = {}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([key, val]) => {
    if (val !== null && val !== undefined && val !== "") {
      qs.append(key, val);
    }
  });
  const str = qs.toString();
  return str ? `?${str}` : "";
}
