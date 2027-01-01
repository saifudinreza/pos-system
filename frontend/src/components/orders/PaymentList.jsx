// Info pembayaran satu order, dipakai di modal dan halaman detail pesanan.

import NeoBadge  from "@/components/ui/NeoBadge";
import NeoButton from "@/components/ui/NeoButton";
import { formatCurrency, formatDateTime, getTransactionStatusConfig, paymentMethodLabel } from "@/lib/utils";

const STATUS_COLOR = { settlement: "green", pending: "yellow", expire: "gray", cancel: "red", deny: "red" };

export function PaymentStatusBadge({ status }) {
  return <NeoBadge color={STATUS_COLOR[status] ?? "gray"}>{getTransactionStatusConfig(status).label}</NeoBadge>;
}

/**
 * @param {Object} order    - detail order dari GET /api/orders/{id}
 * @param {Function} [onCancel] - dipanggil untuk membatalkan transaksi yang masih menunggu
 */
export default function PaymentList({ order, onCancel }) {
  // order.transaction: cadangan selama backend lama masih berjalan
  const list = order.transactions ?? (order.transaction ? [order.transaction] : []);

  return (
    <div className="space-y-2">
      <p className="text-xs font-black uppercase tracking-wider text-brand-black/40">Pembayaran</p>
      {list.length === 0 && <p className="text-sm text-brand-muted">Belum ada pembayaran.</p>}
      {list.map((tx, i) => {
        const kasbon = tx.payment_method === "kasbon";
        const fields = [
          { label: "Metode", val: tx.payment_method ? paymentMethodLabel(tx.payment_method) : "Belum dipilih" },
          tx.amount != null && { label: "Jumlah", val: formatCurrency(tx.amount) },
          { label: kasbon ? "Tanggal kasbon" : "Dibayar", val: formatDateTime(tx.paid_at) },
          tx.is_midtrans && { label: "Dibuat",            val: formatDateTime(tx.created_at) },
          tx.is_midtrans && { label: "ID Transaksi",      val: `#${tx.id}` },
          tx.is_midtrans && { label: "Midtrans Order ID", val: tx.midtrans_order_id ?? "-" },
          tx.is_midtrans && { label: "Midtrans Tx ID",    val: tx.midtrans_transaction_id ?? "-" },
        ].filter(Boolean);

        return (
          <div key={tx.id ?? i} className="p-3 bg-brand-cream border-2 border-brand-black/10 space-y-2">
            {/* Kasbon memakai status order (sisa utang), bukan "Berhasil" */}
            {!kasbon && <PaymentStatusBadge status={tx.status} />}
            <dl className="grid grid-cols-2 gap-2">
              {fields.map(({ label, val }) => (
                <div key={label}>
                  <dt className="text-[10px] font-black uppercase tracking-wider text-brand-black/40">{label}</dt>
                  <dd className="font-mono text-xs font-bold break-all">{val}</dd>
                </div>
              ))}
            </dl>
            {onCancel && tx.id && tx.status === "pending" && (
              <NeoButton variant="danger" size="sm" onClick={() => onCancel(tx)}>
                Batalkan Transaksi
              </NeoButton>
            )}
          </div>
        );
      })}
    </div>
  );
}
