// ============================================================
// demoData.jsx, data contoh toko "Kopi Senja" untuk landing page
//
// Dipakai simulasi kasir di hero, kartu fitur, dan contoh jawaban AI, supaya
// angkanya konsisten. Semua fiktif dan ditandai sebagai contoh di halaman.
// ============================================================

export const TAX_RATE = 0.11;

export const angka = (n) => n.toLocaleString("id-ID");
export const rupiah = (n) => "Rp\u00a0" + angka(n);

// Bentuk gelas dipakai bersama tiga minuman dingin
const GLASS = "M18 14h28l-4 43a4 4 0 0 1-4 4H26a4 4 0 0 1-4-4z";
const STRAW = "M37 1l4 1-4 27h-4z";
const ICE = "M24 26h8v8h-8zM34 30h7v7h-7z";

// `art` = lapisan gambar [path, warna] dari belakang ke depan, viewBox 64x64
export const PRODUCTS = [
  {
    id: "kopi", name: "Kopi Susu Gula Aren", price: 18000, stock: 42,
    art: [[STRAW, "#1F6B55"], [GLASS, "#E8D3B0"], ["M20.4 38h23.2l-1.6 19a4 4 0 0 1-4 4H26a4 4 0 0 1-4-4z", "#6B3F22"], [ICE, "#FBF6EA"]],
  },
  {
    id: "teh", name: "Es Teh Manis", price: 6000, stock: 80,
    art: [["M46 4a11 11 0 1 1-.01 0z", "#F4C542"], [GLASS, "#C8662B"], ["M22 18h5l3 38h-4z", "#E59A5C"], [ICE, "#F6D9BE"]],
  },
  {
    id: "nasi", name: "Nasi Goreng Spesial", price: 25000, stock: 18,
    art: [
      ["M3 45a29 11 0 1 0 58 0a29 11 0 1 0-58 0z", "#B9CBC1"],
      ["M12 44q3-23 20-23t20 23q-20 9-40 0z", "#D07F2E"],
      ["M20 24q11-11 24 0q4 8-8 9q-16 1-16-9z", "#FFF9EC"],
      ["M27 24a5.5 4.5 0 1 1 11 0a5.5 4.5 0 1 1-11 0z", "#F4B400"],
    ],
  },
  {
    id: "americano", name: "Americano", price: 15000, stock: 36,
    art: [
      ["M44 26h5a9 9 0 0 1 0 18h-6v-5h6a4 4 0 0 0 0-8h-5z", "#1F6B55"],
      ["M10 20h36v22a13 13 0 0 1-13 13H23a13 13 0 0 1-13-13z", "#2F8069"],
      ["M14 20h28v3a14 5 0 0 1-28 0z", "#3B2113"],
      ["M21 5q5 5 0 11h3q5-6 0-11zM31 5q5 5 0 11h3q5-6 0-11z", "#B9CBC1"],
    ],
  },
  {
    id: "matcha", name: "Matcha Latte", price: 22000, stock: 3,
    art: [[STRAW, "#0F2A24"], [GLASS, "#F1EBD6"], ["M18 14h28l-2 21q-12 7-24 0z", "#7FA650"], [ICE, "#D5E3BE"]],
  },
  {
    id: "kentang", name: "Kentang Goreng", price: 12000, stock: 0,
    art: [
      ["M13 13h6v26h-6zM21 7h6v32h-6zM29 3h6v36h-6zM37 8h6v31h-6zM45 13h6v26h-6z", "#F4C542"],
      ["M10 28q22 11 44 0l-6 33H16z", "#C8452F"],
      ["M20 43h24v6H20z", "#F2EEE3"],
    ],
  },
];

/** Gambar produk (dekoratif). */
export function ProductArt({ art }) {
  return (
    <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true" className="-ml-1 mb-1.5">
      {art.map(([d, fill]) => <path key={d} d={d} fill={fill} />)}
    </svg>
  );
}
