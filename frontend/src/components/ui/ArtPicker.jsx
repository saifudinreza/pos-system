"use client";

// ArtPicker, kolom "Gambar" untuk form produk & kategori: pratinjau + pilihan
// dari pustaka ilustrasi (lib/productArt.js) + unggah foto sendiri.
//
// Nilai `art`: nama gambar pustaka, atau null = otomatis mengikuti nama.

import { useMemo, useState } from "react";
import { Check, ImagePlus, Images, Search } from "lucide-react";
import BottomSheet from "@/components/mobile/BottomSheet";
import ProductArt from "@/components/ui/ProductArt";
import { neoButtonClass } from "@/components/ui/NeoButton";
import { artFor, artUrl, searchArt } from "@/lib/productArt";

const BTN = neoButtonClass({ variant: "secondary", size: "sm", className: "min-h-[44px] !px-3 flex-1 sm:flex-none whitespace-nowrap" });

/**
 * Props:
 *   name, category : nama produk & kategorinya ({ name, art }), untuk gambar otomatis
 *   art            : pilihan saat ini (null = otomatis)
 *   photo          : URL foto sendiri; kalau ada, foto yang tampil
 *   onArt(art)     : gambar pustaka dipilih, atau null untuk otomatis
 *   onFile(file)   : foto diunggah. Tanpa ini tombol unggah tidak muncul
 */
export default function ArtPicker({ name, category, art, photo, onArt, onFile }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const results = useMemo(() => searchArt(query), [query]);

  const show = () => { setQuery(""); setOpen(true); };
  const pick = (value) => { onArt(value); setOpen(false); };
  const handleFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // supaya berkas yang sama bisa dipilih lagi
    if (file) onFile(file);
  };

  let status = "Otomatis, mengikuti nama";
  if (photo) status = "Foto sendiri";
  else if (art) status = "Dipilih dari pustaka";

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-bold text-brand-black">Gambar</span>
      <div className="flex items-center gap-4">
        <ProductArt src={photo} art={art} name={name} category={category} className="w-20 h-20" />
        <div className="flex-1 min-w-0">
          <p className="text-sm text-brand-muted mb-2">{status}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={show} className={BTN}>
              <Images size={16} aria-hidden="true" className="max-sm:hidden" /> Pilih gambar
            </button>
            {onFile && (
              <label className={`${BTN} cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-offset-2`}>
                <ImagePlus size={16} aria-hidden="true" className="max-sm:hidden" /> Unggah foto
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={handleFile} />
              </label>
            )}
          </div>
        </div>
      </div>

      <BottomSheet isOpen={open} onClose={() => setOpen(false)} title="Pilih gambar" size="lg" full zIndex={60}>
        <label className="relative block sticky top-0 z-10 bg-white -mx-1 px-1 pt-1 pb-3">
          <Search size={18} className="absolute left-[18px] top-[18px] text-brand-muted" aria-hidden="true" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari, mis. kopi atau sabun" aria-label="Cari gambar"
            className="w-full h-[46px] !pl-11 pr-3 text-sm border-2 border-brand-black" />
        </label>
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 pb-4">
          {!query.trim() && (
            <Tile src={artFor(name, category)} label="Otomatis" active={!photo && !art} onClick={() => pick(null)} />
          )}
          {results.map(([file, label]) => (
            <Tile key={file} src={artUrl(file)} label={label} active={!photo && art === file} onClick={() => pick(file)} />
          ))}
        </div>
        {results.length === 0 && (
          <p className="py-8 text-center text-sm text-brand-muted">
            Tidak ada gambar yang cocok. Coba kata lain{onFile ? ", atau unggah foto sendiri" : ""}.
          </p>
        )}
      </BottomSheet>
    </div>
  );
}

function Tile({ src, label, active, onClick }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={`relative flex flex-col items-center gap-1 p-2 pb-2.5 rounded-2xl text-[13px] leading-tight font-medium ${
        active ? "bg-brand-yellow" : "bg-brand-cream hover:bg-brand-sand"
      }`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img loading="lazy" decoding="async" draggable={false} src={src} alt="" className="w-full max-w-[84px] aspect-square object-contain" />
      {label}
      {active && (
        <span className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-brand-black text-white flex items-center justify-center">
          <Check size={14} strokeWidth={3} aria-hidden="true" />
        </span>
      )}
    </button>
  );
}
