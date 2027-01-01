<?php

namespace App\Services;

use App\Support\Tax;
use App\Jobs\SendWhatsAppReceipt;
use App\Models\Customer;
use App\Models\Order;
use App\Models\Product;
use App\Models\Shift;
use App\Models\Transaction;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

/**
 * OfflineOrderSyncService, menyimpan order yang dibuat kasir saat OFFLINE.
 *
 * Analogi: kasir menulis nota di buku saat listrik/internet mati, lalu
 * menyalinnya ke sistem begitu nyala lagi. Uangnya sudah diterima dan barangnya
 * sudah dibawa pulang, jadi sistem TIDAK boleh menolak nota hanya karena stok
 * di sistem kurang atau harga sudah berubah; cukup dicatat & ditandai
 * (sync_flags) supaya admin bisa mengecek.
 *
 * Prinsip (lihat docs/offline-pwa-plan.md):
 *  - Idempoten: client_uuid sama dikirim ulang → 'duplicate', stok tidak
 *    berkurang dua kali.
 *  - Server sumber kebenaran harga: harga & modal diambil dari DB, bukan dari
 *    perangkat. Selisih dengan harga yang dilihat kasir → flag price_changed.
 *  - Stok boleh minus → flag stock_negative.
 *  - Satu order = satu DB transaction, satu order gagal tidak menggagalkan batch.
 *  - Hanya 'rejected' untuk hal fatal: produk tidak ada / milik toko lain.
 *
 * Shift: kasir wajib membuka shift saat online (keputusan owner, fase 1).
 * Perangkat mengirim shift_id yang terbuka saat itu; kalau tidak valid, pakai
 * shift yang sedang terbuka, kalau tidak ada juga → flag no_shift.
 */
class OfflineOrderSyncService
{

    /** Kasir boleh offline maksimal sekian hari; lebih lama → flag late_sync. */
    public const MAX_OFFLINE_DAYS = 3;

    /** Jam perangkat lebih dari sekian menit di masa depan dianggap salah. */
    public const FUTURE_TOLERANCE_MINUTES = 5;

    /** Lebih tua dari ini hampir pasti jam perangkat rusak → pakai jam server. */
    public const MAX_PAST_DAYS = 30;

    /**
     * Proses satu order offline.
     *
     * @param  array $data  satu elemen dari body orders[] (sudah divalidasi)
     * @return array{client_uuid:string,status:string,order_id?:int,order_number?:string,flags?:array,reason?:string}
     */
    public function syncOne(array $data, User $user): array
    {
        $uuid = strtolower($data['client_uuid']);

        if ($existing = $this->findByUuid($uuid, $user)) {
            return $existing;
        }

        try {
            $order = DB::transaction(fn () => $this->createOrder($uuid, $data, $user));
        } catch (RejectedOrderException $e) {
            return ['client_uuid' => $uuid, 'status' => 'rejected', 'reason' => $e->getMessage()];
        } catch (QueryException $e) {
            // Dua request sync paralel membawa uuid yang sama: yang kalah
            // menabrak unique index client_uuid → anggap duplikat.
            if ($existing = $this->findByUuid($uuid, $user)) {
                return $existing;
            }
            throw $e;
        }

        if ($order->customer_phone) {
            SendWhatsAppReceipt::dispatch($order->id);
        }

        return $this->amounts($order) + [
            'client_uuid'  => $uuid,
            'status'       => 'created',
            'order_id'     => $order->id,
            'order_number' => $order->order_number,
            'flags'        => $order->sync_flags ?? [],
        ];
    }

    /**
     * Cari order dengan client_uuid ini. Dicari lintas tenant karena unique
     * index-nya global: uuid yang sudah dipakai toko lain → rejected, tanpa
     * membocorkan data order toko tersebut.
     */
    private function findByUuid(string $uuid, User $user): ?array
    {
        $order = Order::withoutGlobalScopes()->where('client_uuid', $uuid)->first();
        if (! $order) {
            return null;
        }

        if ((string) $order->tenant_id !== (string) $user->tenant_id) {
            return ['client_uuid' => $uuid, 'status' => 'rejected', 'reason' => 'client_uuid sudah dipakai.'];
        }

        return $this->amounts($order) + [
            'client_uuid'  => $uuid,
            'status'       => 'duplicate',
            'order_id'     => $order->id,
            'order_number' => $order->order_number,
            'flags'        => $order->sync_flags ?? [],
        ];
    }

    /** Angka yang dicatat server, dipakai kasir untuk struk. */
    private function amounts(Order $order): array
    {
        return array_map('floatval', $order->only(['subtotal', 'discount', 'tax', 'total']));
    }

    /** Isi DB::transaction: validasi item, kurangi stok, buat order + transaksi + ledger. */
    private function createOrder(string $uuid, array $data, User $user): Order
    {
        $flags = [];
        [$paidAt, $timeFlags] = $this->resolveTime($data['device_created_at']);
        $flags = array_merge($flags, $timeFlags);

        $subtotal = 0;
        $items    = [];

        foreach ($this->mergeItems($data['items']) as $productId => $line) {
            // TenantScope aktif: produk toko lain → null → tolak seluruh order.
            $product = Product::lockForUpdate()->find($productId);
            if (! $product) {
                throw new RejectedOrderException("Produk #{$productId} tidak ditemukan.");
            }

            $qty = $line['quantity'];

            if (! $product->is_active) {
                $flags[] = ['type' => 'product_inactive', 'product_id' => $product->id];
            }

            if ($product->stock < $qty) {
                $flags[] = [
                    'type'       => 'stock_negative',
                    'product_id' => $product->id,
                    'stock'      => (int) $product->stock,
                    'quantity'   => $qty,
                ];
            }

            if ($line['price_seen'] !== null && (float) $line['price_seen'] !== (float) $product->price) {
                $flags[] = [
                    'type'       => 'price_changed',
                    'product_id' => $product->id,
                    'price_seen' => (float) $line['price_seen'],
                    'price'      => (float) $product->price,
                ];
            }

            $itemSubtotal = $product->price * $qty;
            $subtotal    += $itemSubtotal;

            $items[] = [
                'product_id'   => $product->id,
                'quantity'     => $qty,
                'price'        => $product->price,
                'cost'         => $product->cost,
                'subtotal'     => $itemSubtotal,
                'before_stock' => (int) $product->stock,
                'after_stock'  => (int) $product->stock - $qty,
            ];

            $product->decreaseStock($qty);
        }

        [$shiftId, $shiftFlags] = $this->resolveShift($data['shift_id'] ?? null);
        $flags = array_merge($flags, $shiftFlags);

        // Harga di sistem bisa sudah turun: diskon dibatasi ke subtotal, bukan ditolak.
        $discountSeen = (int) ($data['discount'] ?? 0);
        $discount     = min($discountSeen, (int) floor($subtotal));
        if ($discount < $discountSeen) {
            $flags[] = ['type' => 'discount_capped', 'discount_seen' => $discountSeen, 'discount' => $discount];
        }

        // Uang sudah diterima memakai tarif di perangkat. Kalau admin mengubah
        // setelan PPN sesudahnya, order tetap mengikuti yang dibayar pelanggan.
        $tenantRate = Tax::rateFor($user->tenant);
        // Aplikasi kasir versi lama tidak mengirim tarif dan selalu memungut 11%.
        $taxRate    = (float) ($data['tax_rate'] ?? Tax::RATE);
        if ($taxRate !== $tenantRate) {
            $flags[] = ['type' => 'tax_changed', 'tax_rate' => $taxRate];
        }
        $tax   = Tax::amount($subtotal - $discount, $taxRate);
        $total = $subtotal - $discount + $tax;

        // Pelanggan membayar total di layar kasir: catat kalau hitungan server beda
        if (isset($data['total_seen']) && abs((float) $data['total_seen'] - $total) >= 0.01) {
            $flags[] = ['type' => 'total_changed', 'total_seen' => (float) $data['total_seen'], 'total' => (float) $total];
        }

        // Kasir pembuat order bisa beda dengan akun pengirim; hanya diterima kalau satu toko
        $creatorId = isset($data['created_by'])
            && User::whereKey($data['created_by'])->where('tenant_id', $user->tenant_id)->exists()
            ? (int) $data['created_by']
            : $user->id;

        $customer = Customer::findOrCreateByPhone($data['customer_phone'] ?? null, $user->tenant_id);

        $order = new Order([
            'tenant_id'         => $user->tenant_id,
            'user_id'           => $creatorId,
            'customer_id'       => $customer?->id,
            'shift_id'          => $shiftId,
            'order_number'      => Order::generateOrderNumber(),
            'status'            => 'paid',
            'subtotal'          => $subtotal,
            'discount'          => $discount,
            'tax'               => $tax,
            'total'             => $total,
            'notes'             => $data['notes'] ?? null,
            'customer_phone'    => $data['customer_phone'] ?? null,
            'client_uuid'       => $uuid,
            // Semua checkout tunai/QRIS toko lewat jalur sync (online maupun
            // offline). 'offline' hanya kalau perangkat menandai order ini
            // dibuat/terkirim saat tidak terhubung (created_offline).
            'source'            => ! empty($data['created_offline']) ? 'offline' : 'online',
            'device_created_at' => Carbon::parse($data['device_created_at']),
            'sync_flags'        => $flags ?: null,
        ]);
        // Jam transaksi sebenarnya (bukan jam sync), supaya laporan harian,
        // grafik, dan rekap shift yang memfilter created_at tetap benar.
        $order->created_at = $paidAt;
        $order->save();

        $order->items()->createMany(array_map(
            fn ($i) => array_diff_key($i, ['before_stock' => 0, 'after_stock' => 0]),
            $items
        ));

        $method = $data['payment_method'];
        Transaction::create([
            'order_id'          => $order->id,
            'midtrans_order_id' => $order->order_number . '-' . $method . '-offline',
            'status'            => 'settlement',
            'payment_method'    => $method,
            'amount'            => $total,
            'paid_at'           => $paidAt,
        ]);

        foreach ($items as $item) {
            InventoryService::record(
                $item['product_id'],
                $user->tenant_id,
                'sale',
                $item['quantity'],
                $item['before_stock'],
                $item['after_stock'],
                'order',
                $order->id,
                $creatorId,
                'Sync kasir offline'
            );
        }

        return $order;
    }

    /**
     * Gabungkan baris produk yang sama (keranjang bisa mengirim produk dua kali),
     * urut product_id supaya urutan lockForUpdate konsisten (hindari deadlock).
     *
     * @return array<int, array{quantity:int, price_seen:?float}>
     */
    private function mergeItems(array $items): array
    {
        $merged = [];
        foreach ($items as $item) {
            $id = (int) $item['product_id'];
            $merged[$id]['quantity']   = ($merged[$id]['quantity'] ?? 0) + (int) $item['quantity'];
            $merged[$id]['price_seen'] = $item['price_seen'] ?? ($merged[$id]['price_seen'] ?? null);
        }
        ksort($merged);

        return $merged;
    }

    /**
     * Tentukan jam efektif transaksi dari jam perangkat.
     *
     * @return array{0: Carbon, 1: array}
     */
    private function resolveTime(string $deviceTime): array
    {
        $now    = now();
        $device = Carbon::parse($deviceTime)->setTimezone($now->getTimezone());

        if ($device->gt($now->copy()->addMinutes(self::FUTURE_TOLERANCE_MINUTES))
            || $device->lt($now->copy()->subDays(self::MAX_PAST_DAYS))) {
            return [$now, [['type' => 'clock_skew', 'device_created_at' => $device->toIso8601String()]]];
        }

        $flags = [];
        if ($device->lt($now->copy()->subDays(self::MAX_OFFLINE_DAYS))) {
            $flags[] = ['type' => 'late_sync'];
        }

        return [$device, $flags];
    }

    /**
     * Pilih shift untuk order: shift_id dari perangkat (kalau milik toko ini),
     * atau shift yang sedang terbuka, atau tidak ada.
     *
     * @return array{0: ?int, 1: array}
     */
    private function resolveShift(?int $shiftId): array
    {
        // TenantScope aktif di Shift: shift toko lain → null.
        $shift = $shiftId ? Shift::find($shiftId) : null;

        if ($shift) {
            // Shift sudah ditutup sebelum order ini tersinkron: rekap kas shift
            // itu belum memuat order ini, admin perlu tahu.
            return [$shift->id, $shift->status === 'open' ? [] : [['type' => 'shift_closed', 'shift_id' => $shift->id]]];
        }

        $open = Shift::where('status', 'open')->latest('opened_at')->first();
        if ($open) {
            return [$open->id, $shiftId ? [['type' => 'shift_reassigned', 'shift_id' => $open->id]] : []];
        }

        return [null, [['type' => 'no_shift']]];
    }
}
