// ProductArt, gambar produk: foto unggahan dibingkai bulat seperti piring,
// tanpa foto memakai ilustrasi pustaka yang cocok dengan nama/kategorinya.
// Ukuran diatur pemanggil lewat className (mis. "w-10 h-10").

import { artFor } from "@/lib/productArt";

export default function ProductArt({ src, name, category, className = "" }) {
  return src ? (
    <span className={`block shrink-0 rounded-full overflow-hidden border border-[#a98469] bg-brand-sand ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img loading="lazy" decoding="async" draggable={false} src={src} alt="" className="w-full h-full object-cover" />
    </span>
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img loading="lazy" decoding="async" draggable={false} src={artFor(name, category)} alt="" className={`shrink-0 object-contain ${className}`} />
  );
}
