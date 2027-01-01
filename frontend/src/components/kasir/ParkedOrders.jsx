"use client";

// Dialog pesanan tersimpan (#96): beri nama lalu simpan, atau pilih untuk
// dilanjutkan / dihapus.

import { useState } from "react";
import BottomSheet from "@/components/mobile/BottomSheet";
import { neoButtonClass } from "@/components/ui/NeoButton";
import { formatCurrency } from "@/lib/utils";
import { orderTotals } from "@/lib/discount";

const BTN_MAIN = neoButtonClass({ variant: "primary", size: "lg", className: "w-full disabled:opacity-40" });

// Total setelah diskon dan PPN, harga saat disimpan (dicocokkan lagi saat dilanjutkan)
const savedTotals = (order, taxRate) =>
  orderTotals(order.items.reduce((s, i) => s + i.price * i.quantity, 0), order.discount, taxRate);

const defaultName = (order) =>
  order.name || `Pesanan ${new Date(order.created_at).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}`;

// Di-mount hanya saat dialog dibuka, jadi nama selalu mulai kosong
function ParkForm({ busy, onSave }) {
  const [name, setName] = useState("");
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(name); }} className="space-y-4">
      <label className="block font-semibold text-sm">
        Nama pesanan (opsional)
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus
          placeholder="Contoh: Meja 3"
          className="mt-1.5 w-full h-12 px-4 border-2 border-brand-black bg-white" />
      </label>
      <p className="text-sm text-brand-muted">Disimpan di perangkat ini. Stok baru berkurang setelah dibayar.</p>
      <button type="submit" disabled={busy} className={BTN_MAIN}>{busy ? "Menyimpan..." : "Simpan pesanan"}</button>
    </form>
  );
}

export function ParkSheet({ isOpen, onClose, busy, onSave }) {
  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} title="Simpan pesanan" size="sm" zIndex={60}>
      <ParkForm busy={busy} onSave={onSave} />
    </BottomSheet>
  );
}

export function ParkedList({ isOpen, onClose, orders, taxRate, busy, onResume, onDelete }) {
  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} title="Pesanan tersimpan" size="md" zIndex={60}>
      {orders.length === 0 ? (
        <p className="text-center py-8 text-sm text-brand-muted">Belum ada pesanan tersimpan.</p>
      ) : (
        <ul className="divide-y divide-brand-black">
          {orders.map((order) => (
            <li key={order.id} className="py-3 flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-[10rem]">
                <p className="font-semibold">{defaultName(order)}</p>
                <p className="text-sm text-brand-muted line-clamp-2">
                  {order.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}
                </p>
                <p className="text-sm font-mono font-bold text-brand-rust">
                  {formatCurrency(savedTotals(order, taxRate).total)}
                  {savedTotals(order, taxRate).discountError && <span className="font-sans text-danger"> (diskon perlu dicek)</span>}
                </p>
              </div>
              <button type="button" onClick={() => onDelete(order)} disabled={busy}
                className="min-h-[44px] px-3 rounded-xl text-sm font-semibold text-danger hover:bg-red-50 disabled:opacity-40">Hapus</button>
              <button type="button" onClick={() => onResume(order.id)} disabled={busy}
                className={neoButtonClass({ variant: "primary", className: "disabled:opacity-40" })}>Lanjutkan</button>
            </li>
          ))}
        </ul>
      )}
    </BottomSheet>
  );
}
