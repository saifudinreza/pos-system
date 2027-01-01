// ProductArt, gambar produk: foto unggahan dibingkai kotak bersudut bulat,
// tanpa foto memakai ilustrasi pustaka: pilihan pengguna (art), atau yang
// cocok dengan nama/kategorinya. category = objek { name, art }.
// Ukuran diatur pemanggil lewat className (mis. "w-10 h-10").

import { artFor } from "@/lib/productArt";

export default function ProductArt({ src, art, name, category, className = "" }) {
  return src ? (
    <span className={`block shrink-0 rounded-[22%] overflow-hidden border border-[#a98469] bg-brand-sand ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img loading="lazy" decoding="async" draggable={false} src={src} alt="" className="w-full h-full object-cover" />
    </span>
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img loading="lazy" decoding="async" draggable={false} src={artFor(name, category, art)} alt="" className={`shrink-0 object-contain ${className}`} />
  );
}
