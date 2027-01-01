// ============================================================
// productArt, pustaka ilustrasi untuk produk & kategori tanpa foto
//
// Berkas ada di public/images/pustaka/*.webp (path images/ sudah
// dikecualikan dari middleware.js, jadi bisa dimuat tanpa login).
// Urutan pilihan gambar: foto unggahan → pilihan pengguna (kolom `art`) →
// cocok nama produk → pilihan di kategori → cocok nama kategori → kardus. Menambah gambar: taruh .webp lalu tambah satu baris.
// ============================================================

// [berkas, label, kata kunci dipisah |]. Spasi di akhir = kata utuh ("mi " bukan "minyak").
export const ART = [
  ["bakso", "Bakso, mie kuah", "bakso|soto|sop |sup |kuah|ramen|seblak|rawon|bubur"],
  ["ayam", "Ayam", "ayam|bebek|geprek|chicken|daging|rendang|ikan|lele"],
  ["sate", "Sate", "sate|bakaran|sosis"],
  ["miegoreng", "Mie goreng", "mie|mi |bakmi|kwetiau|bihun|spaghetti|pasta"],
  ["nasigoreng", "Nasi", "nasi |makanan|makan |lauk|ricebowl|rice bowl|penyetan"],
  ["kentang", "Kentang goreng", "kentang|french|gorengan|cireng"],
  ["pisanggoreng", "Pisang goreng", "pisang|bakwan|tempe|tahu|risol|lumpia"],
  ["matcha", "Matcha", "matcha|green tea|thai tea|alpukat"],
  ["tehmanis", "Teh, jus", "es teh|es jeruk|es campur|es buah|teh|jus|minuman|sirup|soda|jeruk|lemon"],
  ["cappuccino", "Cappuccino, latte", "cappuccino|latte|mocha|kopi panas"],
  ["americano", "Kopi hitam", "americano|espresso|kopi hitam|tubruk"],
  ["kopisusu", "Kopi susu", "kopi|coffee|boba"],
  ["airmineral", "Botol air, susu", "susu|air |aqua|galon|mineral"],
  ["eskrim", "Es krim", "eskrim|es krim|gelato|ice cream|dessert"],
  ["kue", "Kue", "kue|cake|tart|bolu|brownies|puding"],
  ["croissant", "Croissant", "croissant|pastry|bakery"],
  ["donat", "Donat", "donat|donut"],
  ["rotibakar", "Roti", "roti|toast|sandwich|burger|martabak"],
  ["snack", "Snack", "snack|camilan|cemilan|keripik|kerupuk|biskuit|ciki|permen|cokelat|coklat|jajan"],
  ["apel", "Buah", "buah|apel|mangga|anggur|semangka|pepaya"],
  ["bawang", "Bumbu, sayur", "bawang|bumbu|cabai|cabe|sayur|tomat|garam|merica"],
  ["beras", "Beras, tepung", "beras|tepung|gandum|sembako|jagung"],
  ["minyak", "Minyak", "minyak|kecap|saus|sambal|cuka|madu"],
  ["telur", "Telur", "telur|telor"],
  ["gula", "Gula", "gula|terigu"],
  ["gas", "Gas", "gas|elpiji|lpg"],
  ["cukur", "Alat cukur", "cukur|jenggot|kumis|shaving"],
  ["gunting", "Potong rambut", "potong|rambut|salon|barber|gunting|jahit|permak"],
  ["pomade", "Pomade", "pomade|styling|wax|semir"],
  ["krim", "Krim, skincare", "creambath|krim|cream|skincare|facial|masker|lulur|kosmetik|makeup|kecantikan|serum|spa|perawatan"],
  ["sampo", "Sampo", "sampo|shampoo|keramas|sabun cair|parfum|lotion|pembersih|pewangi|deterjen"],
  ["sabun", "Sabun", "sabun|mandi|odol|sikat"],
  ["bedcover", "Bed cover", "bed|sprei|selimut|bantal|kasur|kamar|gorden|karpet"],
  ["mesincuci", "Cuci", "cuci kilat|kilat|mesin|express|cuci basah|cuci kering|laundry"],
  ["lipat", "Pakaian lipat", "kiloan|setrika|lipat|cuci|handuk|kain"],
  ["jaket", "Jaket", "jaket|hoodie|sweater|jas"],
  ["kemeja", "Kemeja, kaos", "kemeja|kaos|baju|pakaian|satuan|fashion|gamis|hijab|celana|seragam"],
  ["sepatu", "Sepatu", "sepatu|sandal|sneaker"],
  ["lampu", "Listrik", "token|listrik|lampu|elektronik|kabel|charger|baterai"],
  ["hp", "Pulsa, HP", "pulsa|hp|handphone|kuota|paket data|casing|smartphone"],
  ["obat", "Obat", "obat|vitamin|apotek|jamu|suplemen"],
  ["buku", "Buku, ATK", "buku|atk|alat tulis|pulpen|pensil|kertas|fotokopi|print"],
  ["tanaman", "Tanaman", "tanaman|bunga|pupuk|florist|bibit"],
  ["kunci", "Servis, bengkel", "servis|service|bengkel|oli|sparepart|motor|mobil|bangunan|paku|semen|cat tembok|kunci"],
  ["tas", "Tas belanja", "tas|hampers|kado|promo|oleh"],
  ["rokok", "Rokok", "rokok|sigaret|kretek|tembakau|vape|sampoerna|gudang garam|djarum|marlboro"],
  ["rumahtangga", "Kebutuhan rumah", "kebutuhan rumah|rumah tangga|perlengkapan rumah|peralatan rumah|perabot|sapu |ember "],
  ["bundling", "Paket bundling", "paket bundling|bundling|bundle"],
  ["kardus", "Kardus", "barang|lainnya|grosir|kirim|stok"],
];

const KEYWORDS = ART.flatMap(([file, , words]) =>
  words.split("|").map((w) => ({ file, len: w.length, re: new RegExp("[^a-z]" + w) }))
);

const cache = new Map();

/** Cari gambar dari sebuah nama; undefined kalau tidak ada yang cocok. */
export function matchArt(name) {
  if (!name) return undefined;
  if (cache.has(name)) return cache.get(name);
  const text = " " + name.toLowerCase() + " ";
  let best = null;
  // Kata paling depan menang ("Mie Ayam" → mie); posisi sama → kata kunci terpanjang ("Es Krim")
  for (const k of KEYWORDS) {
    const pos = text.search(k.re);
    if (pos >= 0 && (!best || pos < best.pos || (pos === best.pos && k.len > best.len))) {
      best = { pos, len: k.len, file: k.file };
    }
  }
  cache.set(name, best?.file);
  return best?.file;
}

export const artUrl = (file) => `/images/pustaka/${file}.webp`;

const FILES = new Set(ART.map(([file]) => file));

/** Nama gambar dari server; undefined kalau berkasnya tidak (lagi) ada di pustaka. */
const known = (art) => (FILES.has(art) ? art : undefined);

/**
 * URL ilustrasi untuk produk/kategori, selalu menghasilkan gambar.
 * category: objek kategori ({ name, art }), boleh kosong. art: pilihan pengguna.
 */
export const artFor = (name, category, art) =>
  artUrl(known(art) ?? matchArt(name) ?? known(category?.art) ?? matchArt(category?.name) ?? "kardus");

/** Cari di pustaka lewat label & kata kunci; tanpa kata = semua gambar. */
export function searchArt(query) {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return ART;
  return ART.filter(([, label, keywords]) => {
    const text = `${label.toLowerCase()} ${keywords}`;
    return words.every((w) => text.includes(w));
  });
}
