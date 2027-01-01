"use client";

// ============================================================
// Orders Page, Daftar pesanan + detail + aksi status
//
// Data yang diambil:
//   - useOrders hook → GET /api/orders (filter status, metode, sumber &
//     rentang tanggal, pagination via meta)
//   - orderService.getById(id) → detail satu order + pembayarannya (modal)
//
// Aksi per status:
//   pending   → tandai lunas (updateStatus "paid") atau batalkan ("cancelled")
//   paid      → void (modal: PIN toko + alasan)
// Per transaksi berstatus pending → batalkan transaksi (PaymentList).
// Backend: OrderController::updateStatus() untuk pending, void() untuk lunas.
// Keduanya mencatat inventory movement saat stok dikembalikan.
// ============================================================

import { useState } from "react";
import Link from "next/link";
import { toast } from "@/stores/toastStore";
import { useOrders }   from "@/hooks/useOrders";
import orderService    from "@/services/orderService";
import transactionService from "@/services/transactionService";
import PaymentList, { PaymentStatusBadge } from "@/components/orders/PaymentList";
import NeoTable  from "@/components/ui/NeoTable";
import NeoBadge  from "@/components/ui/NeoBadge";
import NeoButton from "@/components/ui/NeoButton";
import NeoModal  from "@/components/ui/NeoModal";
import NeoInput  from "@/components/ui/NeoInput";
import { formatCurrency, formatDateTime, getOrderStatusConfig, getErrorMessage, paymentMethodLabel, PAYMENT_METHODS } from "@/lib/utils";
import { describeSyncFlag } from "@/lib/offline/flags";

/**
 * OrderDetailModal, Modal detail satu order: info pelanggan, item,
 * subtotal/PPN/total, pembayaran, catatan, dan tombol aksi sesuai status.
 * onCancel(id), onVoid(order), onMarkPaid(id) & onCancelTx(order, tx) dioper dari halaman utama.
 */
function OrderDetailModal({ order, onClose, onCancel, onVoid, onMarkPaid, onCancelTx }) {
  if (!order) return null;
  const status = getOrderStatusConfig(order.status, order.kasbon);
  const installed = order.kasbon?.paid > 0; // sudah ada cicilan: tidak bisa di-void
  return (
    <NeoModal isOpen={!!order} onClose={onClose} title={`Order ${order.order_number}`} size="lg">
      <div className="space-y-4">
        {/* Status + info */}
        <div className="flex items-center justify-between flex-wrap gap-3">
          <NeoBadge color={status.badge ?? (order.status === "paid" ? "green" : order.status === "cancelled" ? "red" : "yellow")}>
            {status.label}
          </NeoBadge>
          <span className="text-xs font-mono text-brand-black/50">{formatDateTime(order.created_at)}</span>
        </div>

        {/* Order dari kasir offline + catatan konflik saat sinkron */}
        {(order.source === "offline" || order.sync_flags?.length > 0) && (
          <div className={`p-3 border-2 ${order.sync_flags?.length ? "bg-warning/15 border-warning" : "bg-brand-cream border-brand-black/10"}`}>
            <p className="text-xs font-black uppercase tracking-wider text-brand-black/60 mb-1">
              {order.source === "offline" ? "Dibuat saat kasir offline" : "Catatan sinkron"}{order.sync_flags?.length ? ", perlu dicek" : ""}
            </p>
            {order.sync_flags?.length > 0 && (
              <ul className="list-disc pl-4 space-y-1 text-sm">
                {order.sync_flags.map((flag, i) => (
                  <li key={i}>
                    {describeSyncFlag(flag, (id) =>
                      (order.items ?? []).find((it) => it.product_id === id)?.product_name ?? `produk #${id}`)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Customer info */}
        <div className="p-3 bg-brand-cream border-2 border-brand-black/10 grid grid-cols-2 gap-3">
          <div>
            <p className="text-xs font-black uppercase tracking-wider text-brand-black/40 mb-1">Pelanggan</p>
            <p className="font-bold text-sm">{order.customer_name ?? "-"}</p>
            {order.customer_phone && <p className="text-xs text-brand-black/50 font-mono">{order.customer_phone}</p>}
          </div>
          <div>
            <p className="text-xs font-black uppercase tracking-wider text-brand-black/40 mb-1">Kasir</p>
            <p className="font-bold text-sm">{order.user?.name ?? "-"}</p>
          </div>
        </div>

        {/* Items */}
        <div>
          <p className="text-xs font-black uppercase tracking-wider text-brand-black/40 mb-2">Item Pesanan</p>
          <div className="border-2 border-brand-black overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-brand-cream border-b-2 border-brand-black">
                  <th className="px-3 py-2 text-left text-xs font-black text-brand-black/60">Produk</th>
                  <th className="px-3 py-2 text-center text-xs font-black text-brand-black/60">Qty</th>
                  <th className="px-3 py-2 text-right text-xs font-black text-brand-black/60">Harga</th>
                  <th className="px-3 py-2 text-right text-xs font-black text-brand-black/60">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-black/10">
                {(order.items ?? order.order_items ?? []).map((item, i) => (
                  <tr key={i} className="hover:bg-brand-yellow/5">
                    <td className="px-3 py-2 font-medium text-sm">{item.product_name ?? item.product?.name ?? item.name ?? "-"}</td>
                    <td className="px-3 py-2 text-center font-mono text-sm">{item.quantity}</td>
                    <td className="px-3 py-2 text-right font-mono text-xs">{formatCurrency(item.price ?? item.unit_price)}</td>
                    <td className="px-3 py-2 text-right font-black font-mono text-sm">{formatCurrency((item.price ?? item.unit_price) * item.quantity)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Totals */}
        <div className="space-y-1.5 text-sm">
          {order.subtotal && (
            <div className="flex justify-between text-brand-black/60">
              <span>Subtotal</span>
              <span className="font-mono">{formatCurrency(order.subtotal)}</span>
            </div>
          )}
          {Number(order.discount) > 0 && (
            <div className="flex justify-between text-xs text-brand-black/50">
              <span>Diskon</span>
              <span className="font-mono">-{formatCurrency(order.discount)}</span>
            </div>
          )}
          {Number(order.tax) > 0 && (
            <div className="flex justify-between text-xs text-brand-black/50">
              <span>PPN 11%</span>
              <span className="font-mono">{formatCurrency(order.tax)}</span>
            </div>
          )}
          <div className="flex justify-between font-black text-base border-t-2 border-brand-black pt-2">
            <span>TOTAL</span>
            <span className="font-mono">{formatCurrency(order.total)}</span>
          </div>
          {order.status === "paid" && order.kasbon && (
            <>
              <div className="flex justify-between"><span>Kasbon sudah dibayar</span><span className="font-mono">{formatCurrency(order.kasbon.paid)}</span></div>
              <div className="flex justify-between font-bold"><span>Sisa utang</span><span className="font-mono">{formatCurrency(order.kasbon.remaining)}</span></div>
              <Link href="/kasbon" className="inline-block font-bold underline underline-offset-2">Lihat di Kasbon</Link>
            </>
          )}
        </div>

        <PaymentList order={order} onCancel={(tx) => onCancelTx(order, tx)} />

        {/* Notes */}
        {order.notes && (
          <div className="p-3 bg-brand-cream border border-brand-black/20 text-sm text-brand-black/70">
            <span className="font-bold text-xs text-brand-black/40">Catatan: </span>{order.notes}
          </div>
        )}

        {/* Jejak void */}
        {order.void && (
          <div className="p-3 bg-brand-cream border border-brand-black/20 text-sm text-brand-black/70">
            <span className="font-bold text-xs text-brand-black/40">Di-void: </span>
            {order.void.reason} ({order.void.by ?? "-"}, {order.void.at})
          </div>
        )}

        {/* Actions */}
        {order.status !== "cancelled" && (
          <div className="flex gap-3 justify-end pt-2 border-t border-brand-black/10">
            {order.status === "pending" && (
              <>
                {/* Tandai Lunas: berguna untuk bayar tunai atau testing tanpa ngrok */}
                <NeoButton variant="primary" size="sm" onClick={() => onMarkPaid(order.id)}>
                   Tandai Lunas
                </NeoButton>
                <NeoButton variant="danger" size="sm" onClick={() => onCancel(order.id)}>
                  Batalkan Order
                </NeoButton>
              </>
            )}
            {order.status === "paid" && installed && (
              <p className="text-sm text-brand-muted mr-auto">Kasbon ini sudah ada cicilan, jadi tidak bisa di-void.</p>
            )}
            {order.status === "paid" && !installed && (
              <NeoButton variant="danger" size="sm" onClick={() => onVoid(order)}>
                Void Order
              </NeoButton>
            )}
          </div>
        )}
      </div>
    </NeoModal>
  );
}

/**
 * VoidModal, void order lunas: PIN toko (tersembunyi) + alasan.
 * PIN dicek di backend; pesan errornya ditampilkan di dalam modal.
 */
function VoidModal({ order, onClose, onDone, onFail }) {
  const [pin, setPin]       = useState("");
  const [reason, setReason] = useState("");
  const [error, setError]   = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const res = await orderService.void(order.id, pin, reason.trim());
      toast(res.message, "success");
      onDone();
    } catch (err) {
      setError(err?.response?.status === 429
        ? "Terlalu banyak percobaan. Tunggu satu menit lalu coba lagi."
        : getErrorMessage(err));
      setPin("");
      onFail();
    } finally {
      setSaving(false);
    }
  };

  return (
    <NeoModal isOpen onClose={onClose} title={`Void ${order.order_number}`} size="sm">
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-sm text-brand-black/70">
          Order senilai <span className="font-black font-mono">{formatCurrency(order.total)}</span> akan dibatalkan
          dan stoknya dikembalikan. {order.kasbon ? "Utang pelanggan untuk order ini ikut dihapus. " : ""}Tindakan ini tidak bisa diurungkan.
        </p>
        <p className="text-sm p-3 bg-warning/15 border-2 border-warning">
          Pembayaran lewat Midtrans tidak dikembalikan otomatis. Lakukan refund secara manual.
        </p>
        {error && (
          <p role="alert" className="text-sm text-red-600 font-semibold bg-red-50 p-3 border-2 border-red-300">{error}</p>
        )}
        <NeoInput label="PIN Void (6 angka)" id="void-pin" type="password" inputMode="numeric"
          pattern="[0-9]{6}" maxLength={6} autoComplete="new-password" required
          value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
        <NeoInput label="Alasan" id="void-reason" maxLength={255} required
          placeholder="Contoh: salah input pesanan"
          value={reason} onChange={(e) => setReason(e.target.value)} />
        <div className="flex gap-3 justify-end">
          <NeoButton type="button" variant="secondary" size="sm" onClick={onClose}>Batal</NeoButton>
          <NeoButton type="submit" variant="danger" size="sm"
            disabled={saving || pin.length !== 6 || !reason.trim()}>
            {saving ? "Memproses..." : "Void Order"}
          </NeoButton>
        </div>
      </form>
    </NeoModal>
  );
}

export default function OrdersPage() {
  const { orders, meta, isLoading, error, updateFilters, goToPage, updateStatus, refetch } = useOrders();
  const [voidOrder, setVoidOrder] = useState(null);
  const [detailOrder, setDetailOrder] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  /**
   * openDetail, Ambil detail lengkap order (GET /api/orders/{id}) lalu
   * tampilkan di modal. Response bisa berbentuk { data } atau langsung objek.
   */
  const openDetail = async (id) => {
    setLoadingDetail(true);
    try {
      const data = await orderService.getById(id);
      setDetailOrder(data.data ?? data);
    } catch { toast("Gagal memuat detail order", "error"); }
    finally { setLoadingDetail(false); }
  };

  /**
   * runAction, jalankan aksi lalu muat ulang daftar, berhasil atau gagal.
   * Gagal: cukup toast, dan modal yang terbuka diisi status terbaru.
   */
  const runAction = async (orderId, action) => {
    try {
      await action();
      setDetailOrder(null);
    } catch (err) {
      toast(getErrorMessage(err), "error");
      if (detailOrder?.id === orderId) {
        const fresh = await orderService.getById(orderId).catch(() => null);
        if (fresh) setDetailOrder((open) => (open?.id === orderId ? fresh : open));
      }
    }
    refetch();
  };

  /** handleMarkPaid, Tandai order pending menjadi lunas (bayar tunai/manual). */
  const handleMarkPaid = (id) => {
    if (!confirm("Tandai order ini sebagai LUNAS? (Bayar Tunai / Manual)")) return;
    void runAction(id, () => updateStatus(id, "paid"));
  };

  /** handleCancel, Batalkan order yang belum dibayar. */
  const handleCancel = (id) => {
    if (!confirm("Batalkan order ini? Tindakan tidak dapat dibatalkan.")) return;
    void runAction(id, () => updateStatus(id, "cancelled"));
  };

  /** handleCancelTx, Batalkan transaksi digital yang masih menunggu. */
  const handleCancelTx = (order, tx) => {
    // Backend hanya ikut membatalkan order yang masih pending
    const message = order.status === "pending"
      ? "Batalkan transaksi ini? Stok produk akan dikembalikan dan order akan dibatalkan."
      : "Batalkan transaksi yang tertinggal ini? Order dan stok tidak berubah.";
    if (!confirm(message)) return;
    void runAction(order.id, () => transactionService.cancel(tx.id));
  };

  // ── Definisi kolom tabel ──
  const columns = [
    {
      key: "order_number", label: "No. Order",
      render: (v, row) => (
        <div className="flex items-center gap-1.5 flex-wrap">
          <button onClick={() => openDetail(row.id)} className="font-bold text-sm font-mono underline underline-offset-2 hover:opacity-70 text-left">
            {v}
          </button>
          {row.source === "offline" && <NeoBadge color="info">Offline</NeoBadge>}
          {row.sync_flags?.length > 0 && <NeoBadge color="warning">Perlu dicek</NeoBadge>}
        </div>
      ),
    },
    { key: "customer_name", label: "Pelanggan", render: (v) => <span className="text-sm">{v ?? "-"}</span> },
    { key: "user",          label: "Kasir",     render: (v) => <span className="text-sm">{v?.name ?? "-"}</span> },
    {
      key: "status", label: "Status",
      render: (v, row) => {
        const s = getOrderStatusConfig(v, row.kasbon);
        return <NeoBadge color={s.badge ?? (v === "paid" ? "green" : v === "cancelled" ? "red" : "yellow")}>{s.label}</NeoBadge>;
      },
    },
    { key: "total",      label: "Total",   render: (v) => <span className="font-mono font-bold text-sm">{formatCurrency(v)}</span> },
    {
      key: "transaction", label: "Pembayaran",
      render: (tx, row) => tx ? (
        <div className="flex items-center gap-1.5 flex-wrap max-md:justify-end">
          <span className="text-xs font-black font-mono">{tx.payment_method ? paymentMethodLabel(tx.payment_method) : "Belum dipilih"}</span>
          {tx.payment_method !== "kasbon" && <PaymentStatusBadge status={tx.status} />}
          {row.settled_count > 1 && <NeoBadge color="warning">Dibayar {row.settled_count}x</NeoBadge>}
          {row.leftover_pending && <NeoBadge color="warning">Ada transaksi menunggu</NeoBadge>}
        </div>
      ) : <span className="text-brand-black/30 text-xs">-</span>,
    },
    { key: "paid_at", label: "Dibayar", render: (_, row) => <span className="text-xs font-mono">{formatDateTime(row.transaction?.paid_at)}</span> },
    { key: "created_at", label: "Tanggal", render: (v) => <span className="text-xs font-mono">{formatDateTime(v)}</span> },
    {
      key: "id", label: "Aksi",
      render: (id, row) => (
        <div className="flex flex-wrap gap-2">
          <NeoButton size="sm" variant="secondary" onClick={() => openDetail(id)} disabled={loadingDetail}>
            Detail
          </NeoButton>
          {row.status === "pending" && (
            <NeoButton size="sm" variant="danger" onClick={() => handleCancel(id)}>
              Batalkan
            </NeoButton>
          )}
        </div>
      ),
    },
  ];

  // ── Render: header → filter status/tanggal → tabel → pagination → modal detail ──
  return (
    <div className="space-y-5 page-fade">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-h1 font-grotesk">Pesanan</h2>
          <p className="text-sm text-brand-black/50">{meta?.total ?? 0} pesanan</p>
        </div>
      </div>

      {error && (
        <p role="alert" className="p-3 bg-red-50 border-2 border-red-300 text-sm text-red-700 font-semibold">{error}</p>
      )}

      <div className="filter-bar flex gap-2 sm:gap-3 flex-wrap max-sm:[&>*]:flex-1 max-sm:[&>*]:min-w-[44%]">
        <select
          aria-label="Filter status"
          onChange={(e) => {
            // Kadaluarsa adalah status pembayaran, bukan status order
            const v = e.target.value;
            updateFilters(v === "expire" ? { status: "", payment_status: v } : { status: v, payment_status: "" });
          }}
          className="px-3 py-2 text-sm border-2 border-brand-black outline-none bg-white"
          style={{ boxShadow: "2px 2px 0 var(--shadow)" }}
        >
          <option value="">Semua Status</option>
          <option value="pending">Menunggu Bayar</option>
          <option value="paid">Lunas</option>
          <option value="cancelled">Dibatalkan</option>
          <option value="expire">Pembayaran Kadaluarsa</option>
        </select>
        <select
          aria-label="Filter metode bayar"
          onChange={(e) => updateFilters({ payment_method: e.target.value })}
          className="px-3 py-2 text-sm border-2 border-brand-black outline-none bg-white"
          style={{ boxShadow: "2px 2px 0 var(--shadow)" }}
        >
          <option value="">Semua Metode</option>
          {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{paymentMethodLabel(m)}</option>)}
        </select>
        {/* Order dari kasir offline (sinkron belakangan) */}
        <select
          onChange={(e) => {
            const v = e.target.value;
            updateFilters({
              source: v === "offline" ? "offline" : undefined,
              flagged: v === "flagged" ? 1 : undefined,
              payment_check: v === "payment" ? 1 : undefined,
              page: 1,
            });
          }}
          className="px-3 py-2 text-sm border-2 border-brand-black outline-none bg-white"
          style={{ boxShadow: "2px 2px 0 var(--shadow)" }}
          aria-label="Filter sumber order"
        >
          <option value="">Semua Sumber</option>
          <option value="offline">Kasir Offline</option>
          <option value="flagged">Perlu Dicek</option>
          <option value="payment">Pembayaran Perlu Dicek</option>
        </select>
        <input type="date" aria-label="Dari tanggal" className="px-3 py-2 text-sm border-2 border-brand-black outline-none"
          style={{ boxShadow: "2px 2px 0 var(--shadow)" }}
          onChange={(e) => updateFilters({ date_from: e.target.value, page: 1 })} />
        <input type="date" aria-label="Sampai tanggal" className="px-3 py-2 text-sm border-2 border-brand-black outline-none"
          style={{ boxShadow: "2px 2px 0 var(--shadow)" }}
          onChange={(e) => updateFilters({ date_to: e.target.value, page: 1 })} />
      </div>

      <NeoTable columns={columns} data={orders} isLoading={isLoading} emptyText="Belum ada pesanan" />

      {meta && meta.last_page > 1 && (
        <div className="flex justify-center gap-2 flex-wrap">
          {Array.from({ length: Math.min(meta.last_page, 10) }, (_, i) => i + 1).map((p) => (
            <button key={p} onClick={() => goToPage(p)}
              className={`w-11 h-11 text-sm font-bold border-2 border-brand-black ${p === meta.current_page ? "bg-brand-yellow" : "bg-white hover:bg-brand-yellow/30"}`}
              style={{ boxShadow: "2px 2px 0 var(--shadow)" }}
            >{p}</button>
          ))}
        </div>
      )}

      <OrderDetailModal order={detailOrder} onClose={() => setDetailOrder(null)} onCancel={handleCancel} onMarkPaid={handleMarkPaid}
        onCancelTx={handleCancelTx}
        onVoid={(order) => { setDetailOrder(null); setVoidOrder(order); }} />
      {voidOrder && (
        <VoidModal order={voidOrder} onClose={() => setVoidOrder(null)}
          onDone={() => { setVoidOrder(null); refetch(); }} onFail={refetch} />
      )}
    </div>
  );
}
