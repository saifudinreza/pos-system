"use client";

// ============================================================
// Kasbon, pelanggan yang masih berutang + catat cicilan
//
//   GET  /api/debts                  → daftar pelanggan dan sisa utang
//   GET  /api/customers/{id}/debts   → pesanan, cicilan, dan sisa per pesanan
//   POST /api/debts/{order}/payments → catat cicilan (tidak bisa diubah/dihapus)
//
// Cicilan tunai masuk kas shift yang sedang terbuka.
// ============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import debtService from "@/services/debtService";
import NeoTable from "@/components/ui/NeoTable";
import NeoBadge from "@/components/ui/NeoBadge";
import NeoButton from "@/components/ui/NeoButton";
import NeoModal from "@/components/ui/NeoModal";
import NeoInput from "@/components/ui/NeoInput";
import NeoSelect from "@/components/ui/NeoSelect";
import { toast } from "@/stores/toastStore";
import { uuid } from "@/lib/offline/sync";
import { formatCurrency, getErrorMessage } from "@/lib/utils";

const METHODS = [
  { value: "cash", label: "Tunai" },
  { value: "qris", label: "QRIS" },
  { value: "transfer", label: "Transfer" },
];
const methodLabel = (value) => METHODS.find((m) => m.value === value)?.label ?? value;
const displayPhone = (phone) => (phone?.startsWith("62") ? "0" + phone.slice(2) : (phone ?? "-"));

// Cicilan yang belum dijawab server, per pesanan. Disimpan di luar komponen
// supaya Batal atau menutup dialog tidak menghasilkan kunci baru.
const unsent = new Map();

/** PaymentForm, satu cicilan untuk satu pesanan. */
function PaymentForm({ order, onDone, onCancel }) {
  const [pending, setPending] = useState(() => unsent.get(order.id) ?? null);
  const [amount, setAmount] = useState(() => String(pending?.amount ?? ""));
  const [method, setMethod] = useState(pending?.method ?? "cash");
  const [note, setNote]     = useState(pending?.note ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError]   = useState("");
  const busy = useRef(false);

  const value = Number(amount);

  const submit = async (e) => {
    e.preventDefault();
    if (busy.current) return;
    // Kirim ulang tidak diperiksa lagi: sisa utang bisa sudah terpotong olehnya
    if (!pending && (!value || value > order.remaining)) {
      setError(`Isi nominal 1 sampai ${formatCurrency(order.remaining)}.`);
      return;
    }
    const payload = pending ?? { amount: value, method, note: note.trim() || undefined, client_key: uuid() };
    unsent.set(order.id, payload);
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      const res = await debtService.pay(order.id, payload);
      unsent.delete(order.id);
      toast(res.message, "success");
      onDone();
    } catch (err) {
      const status = err.response?.status;
      if (status === 422 || (!pending && status && status < 500)) {
        unsent.delete(order.id);
        setPending(null);
        setError(getErrorMessage(err));
      } else {
        setPending(payload);
      }
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3 border-t border-brand-black/60 pt-3">
      {pending && (
        <p role="alert" className="text-sm font-semibold text-danger bg-red-50 rounded-xl p-3">
          Cicilan mungkin sudah tercatat. Tekan Simpan lagi, tidak akan tercatat dua kali.
        </p>
      )}
      {error && <p role="alert" className="text-sm font-semibold text-danger bg-red-50 rounded-xl p-3">{error}</p>}
      <NeoInput label="Nominal (Rp)" id={`bayar-${order.id}`} inputMode="numeric" required disabled={!!pending}
        value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))}
        placeholder={String(order.remaining)} />
      <NeoButton type="button" variant="secondary" size="sm" disabled={!!pending} onClick={() => setAmount(String(order.remaining))}>
        Bayar semua ({formatCurrency(order.remaining)})
      </NeoButton>
      <NeoSelect label="Cara bayar" id={`cara-${order.id}`} options={METHODS} disabled={!!pending}
        value={method} onChange={(e) => setMethod(e.target.value)} />
      <NeoInput label="Catatan (opsional)" id={`catatan-${order.id}`} maxLength={255} disabled={!!pending}
        value={note} onChange={(e) => setNote(e.target.value)} />
      <p className="text-xs text-brand-muted">
        {method === "cash" ? "Uang tunai masuk kas shift yang sedang terbuka." : "Tidak menambah uang di laci."}
        {" "}Cicilan yang sudah disimpan tidak bisa diubah atau dihapus.
      </p>
      <div className="flex gap-3 justify-end">
        <NeoButton type="button" variant="secondary" size="sm" onClick={() => onCancel(!!pending)}>Batal</NeoButton>
        <NeoButton type="submit" variant="primary" size="sm" disabled={saving || (!value && !pending)}>
          {saving ? "Menyimpan..." : "Simpan cicilan"}
        </NeoButton>
      </div>
    </form>
  );
}

/** DebtOrder, satu pesanan kasbon: barang, cicilan, sisa. */
function DebtOrder({ order, onPaid }) {
  const [open, setOpen] = useState(() => unsent.has(order.id));

  return (
    <article className="rounded-neo-lg border-2 border-brand-black bg-white p-4 space-y-3 text-sm">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <p className="font-mono font-bold break-all">{order.order_number}</p>
          <p className="text-xs text-brand-muted">{order.created_at}</p>
        </div>
        <NeoBadge color={order.remaining > 0 ? "yellow" : "green"}>
          {order.remaining > 0 ? "KASBON" : "Kasbon lunas"}
        </NeoBadge>
      </div>
      <ul className="text-brand-muted">
        {order.items.map((item, i) => (
          <li key={i}>{item.quantity} × {item.product_name}</li>
        ))}
      </ul>
      <dl className="space-y-1">
        <div className="flex justify-between"><dt>Total</dt><dd className="font-mono">{formatCurrency(order.total)}</dd></div>
        <div className="flex justify-between"><dt>Sudah dibayar</dt><dd className="font-mono">{formatCurrency(order.paid)}</dd></div>
        <div className="flex justify-between font-bold"><dt>Sisa utang</dt><dd className="font-mono">{formatCurrency(order.remaining)}</dd></div>
      </dl>
      {order.payments.length > 0 && (
        <ul className="border-t border-brand-black/60 pt-2 space-y-1">
          {order.payments.map((p) => (
            <li key={p.payment_id} className="flex justify-between gap-3">
              <span className="min-w-0">
                {p.created_at}, {methodLabel(p.method)}, {p.by ?? "-"}
                {p.note && <span className="block text-xs text-brand-muted break-words">{p.note}</span>}
              </span>
              <span className="font-mono shrink-0">{formatCurrency(p.amount)}</span>
            </li>
          ))}
        </ul>
      )}
      {/* Cicilan yang belum dijawab tetap bisa dikirim ulang walau sisanya sudah 0 */}
      {(order.remaining > 0 || unsent.has(order.id)) && (open
        ? <PaymentForm order={order} onCancel={(unanswered) => { setOpen(false); if (unanswered) onPaid(); }} onDone={() => { setOpen(false); onPaid(); }} />
        : <NeoButton variant="primary" size="sm" onClick={() => setOpen(true)}>Catat cicilan</NeoButton>)}
    </article>
  );
}

export default function KasbonPage() {
  const [rows, setRows]       = useState([]);
  const [total, setTotal]     = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState("");
  const [detail, setDetail]   = useState(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await debtService.getAll();
      setRows(res.data ?? []);
      setTotal(res.meta?.total_remaining ?? 0);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const openDetail = async (customerId) => {
    try {
      setDetail(await debtService.getByCustomer(customerId));
    } catch (err) {
      toast(getErrorMessage(err), "error");
    }
  };

  const columns = [
    {
      key: "name", label: "Pelanggan",
      render: (name, row) => (
        <div>
          <p className="font-bold">{name ?? displayPhone(row.phone)}</p>
          {name && <p className="text-xs font-mono text-brand-muted">{displayPhone(row.phone)}</p>}
        </div>
      ),
    },
    { key: "orders_count", label: "Pesanan" },
    { key: "since", label: "Sejak" },
    { key: "remaining", label: "Sisa utang", render: (v) => <span className="font-mono font-bold">{formatCurrency(v)}</span> },
    {
      key: "customer_id", label: "Aksi",
      render: (id) => (
        <div className="flex">
          <NeoButton size="sm" variant="secondary" onClick={() => void openDetail(id)}>Detail</NeoButton>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5 page-fade">
      <div>
        <h2 className="text-h1">Kasbon</h2>
        <p className="text-sm text-brand-muted">Total utang belum dibayar: <span className="font-mono font-bold">{formatCurrency(total)}</span></p>
      </div>

      {error && <p role="alert" className="text-sm font-semibold text-danger bg-red-50 rounded-xl p-3">{error}</p>}

      <NeoTable columns={columns} data={rows.map((r) => ({ ...r, id: r.customer_id }))} isLoading={loading}
        emptyText="Tidak ada utang. Kasbon dicatat dari halaman Kasir." />

      <NeoModal isOpen={!!detail} onClose={() => setDetail(null)} size="lg"
        title={detail ? `Kasbon ${detail.name ?? displayPhone(detail.phone)}` : "Kasbon"}>
        {detail && (
          <div className="space-y-4">
            <div className="flex justify-between items-baseline">
              <span className="text-brand-muted text-sm">{displayPhone(detail.phone)}</span>
              <span className="font-bold font-mono text-xl">{formatCurrency(detail.remaining)}</span>
            </div>
            {/* Yang masih berutang di atas */}
            {[...detail.orders].sort((a, b) => (b.remaining > 0) - (a.remaining > 0)).map((order) => (
              <DebtOrder key={order.id} order={order}
                onPaid={() => { void openDetail(detail.customer_id); void load(); }} />
            ))}
          </div>
        )}
      </NeoModal>
    </div>
  );
}
