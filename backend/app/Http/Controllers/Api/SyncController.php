<?php

namespace App\Http\Controllers\Api;

use App\Support\Tax;
use App\Http\Controllers\Controller;
use App\Models\Category;
use App\Models\Product;
use App\Models\Shift;
use Carbon\Carbon;
use App\Services\OfflineOrderSyncService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * SyncController, endpoint sinkronisasi kasir offline (PWA).
 *
 * GET  /api/sync/catalog (role admin, kasir, developer yang punya toko)
 * POST /api/sync/orders  (role admin, kasir, developer yang punya toko)
 *
 * Katalog: bekal kasir sebelum offline, produk aktif + kategori + QRIS toko +
 * shift aktif. Disimpan perangkat di IndexedDB.
 *
 * Perangkat kasir menyimpan order offline di antrian lokal (outbox), lalu
 * mengirimnya ke sini begitu online. Balasan per order:
 *   created   = tersimpan
 *   duplicate = client_uuid sudah pernah tersimpan (aman dikirim ulang)
 *   rejected  = tidak bisa disimpan, lihat reason (jangan dikirim ulang)
 * Status HTTP 200 walau sebagian rejected; 422 hanya kalau payload rusak.
 *
 * Detail aturan (stok minus, harga berubah, shift, jam perangkat) ada di
 * OfflineOrderSyncService dan docs/offline-pwa-plan.md.
 */
class SyncController extends Controller
{
    public function __construct(private OfflineOrderSyncService $sync)
    {
    }

    /**
     * GET /api/sync/catalog?since=<iso8601>
     *
     * Tanpa since: semua produk aktif & kategori (full).
     * Dengan since: hanya yang berubah sejak itu (delta), ditambah product_ids
     * & category_ids = daftar LENGKAP id yang masih berlaku, supaya perangkat
     * bisa menghapus yang sudah dinonaktifkan/dihapus/keluar dari limit paket.
     *
     * Limit paket mengikuti ProductController::index (Free 50 produk terbaru,
     * 15 kategori), null = tidak terbatas (jangan pakai ??, lihat CLAUDE.md).
     */
    public function catalog(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! $user->tenant_id) {
            return response()->json(['message' => 'Akun ini tidak terhubung ke toko.'], 403);
        }

        $request->validate(['since' => ['nullable', 'date']]);
        // Mundur 5 detik + >=, supaya perubahan di detik yang sama dengan server_time
        // sebelumnya tidak terlewat. Kirim ulang beberapa baris tidak masalah.
        $since = $request->filled('since')
            ? Carbon::parse($request->query('since'))->setTimezone(config('app.timezone'))->subSeconds(5)
            : null;

        $plan = $this->getEffectivePlan($user);

        // ----- PRODUK -----
        $productLimit = $this->productReadLimits($plan);
        $productIds   = Product::where('is_active', true)
            ->orderBy('created_at', 'desc')
            ->when($productLimit !== null, fn ($q) => $q->take($productLimit))
            ->pluck('id');

        $products = Product::with('category')
            ->whereIn('id', $productIds)
            ->when($since, fn ($q) => $q->where('updated_at', '>=', $since))
            ->get()
            ->map(fn (Product $p) => [
                'id'          => $p->id,
                'name'        => $p->name,
                'sku'         => $p->sku,
                'price'       => (float) $p->price,
                'stock'       => (int) $p->stock,
                'stock_alert' => (int) $p->stock_alert,
                'is_active'   => (bool) $p->is_active,
                'image_url'   => $p->image ? url('/api/media/' . $p->image) : null,
                'art'         => $p->art,
                'category'    => $p->category ? ['id' => $p->category->id, 'name' => $p->category->name, 'art' => $p->category->art] : null,
                'created_at'  => $p->created_at?->toIso8601String(),
                'updated_at'  => $p->updated_at?->toIso8601String(),
            ])
            ->values();

        // ----- KATEGORI -----
        $categoryLimit = $this->categoryReadLimits($plan);
        $categoryIds   = Category::where('is_active', true)
            ->orderBy('name')
            ->when($categoryLimit !== null, fn ($q) => $q->take($categoryLimit))
            ->pluck('id');

        $categories = Category::whereIn('id', $categoryIds)
            ->when($since, fn ($q) => $q->where('updated_at', '>=', $since))
            ->orderBy('name')
            ->get()
            ->map(fn (Category $c) => ['id' => $c->id, 'name' => $c->name, 'slug' => $c->slug, 'art' => $c->art])
            ->values();

        // ----- SHIFT AKTIF (per-tenant) -----
        $shift = Shift::where('status', 'open')->latest('opened_at')->first();

        $tenant = $user->tenant;

        return response()->json([
            'message' => 'Katalog berhasil diambil.',
            'data'    => [
                'full'           => $since === null,
                'products'       => $products,
                'product_ids'    => $productIds->values(),
                'categories'     => $categories,
                'category_ids'   => $categoryIds->values(),
                'shift'          => $shift ? [
                    'id'           => $shift->id,
                    'shift_number' => $shift->shift_number,
                    'shift_name'   => $shift->shift_name,
                    'start_time'   => $shift->start_time ? substr($shift->start_time, 0, 5) : null,
                    'end_time'     => $shift->end_time ? substr($shift->end_time, 0, 5) : null,
                    'opened_at'    => $shift->opened_at?->toIso8601String(),
                ] : null,
                'tenant'         => [
                    'id'             => $tenant?->id,
                    'name'           => $tenant?->name,
                    'qris_image_url' => $tenant?->qris_image ? url('/api/media/' . $tenant->qris_image) : null,
                ],
                'plan'           => $plan,
                // Kasir baru menampilkan kolom diskon kalau server mengenalnya
                'discount_supported' => true,
                // Tombol Kasbon hanya tampil kalau server (dan migrasinya) siap
                'kasbon_supported' => \App\Models\DebtPayment::available(),
                'tax_rate'       => Tax::rateFor($tenant),
                'max_offline_days' => OfflineOrderSyncService::MAX_OFFLINE_DAYS,
                'server_time'    => now()->toIso8601String(),
            ],
        ]);
    }

    public function orders(Request $request): JsonResponse
    {
        $user = $request->user();

        // Developer tanpa toko (tenant_id null) tidak punya kasir/stok sendiri.
        if (! $user->tenant_id) {
            return response()->json(['message' => 'Akun ini tidak terhubung ke toko.'], 403);
        }

        $validated = $request->validate([
            'orders'                      => ['required', 'array', 'min:1', 'max:50'],
            'orders.*.client_uuid'        => ['required', 'uuid', 'distinct'],
            'orders.*.device_created_at'  => ['required', 'date'],
            'orders.*.payment_method'     => ['required', 'in:cash,qris'],
            // ↑ Hanya pembayaran yang dikonfirmasi kasir. Midtrans butuh internet,
            //   jadi tidak pernah lewat jalur offline.
            'orders.*.shift_id'           => ['nullable', 'integer'],
            'orders.*.discount'           => ['nullable', 'integer', 'min:0'],
            'orders.*.total_seen'         => ['nullable', 'numeric', 'min:0'],
            'orders.*.created_by'         => ['nullable', 'integer'],
            'orders.*.amount_tendered'    => ['nullable', 'numeric', 'min:0'],
            'orders.*.customer_phone'     => ['nullable', 'string', 'max:20'],
            'orders.*.notes'              => ['nullable', 'string', 'max:500'],
            'orders.*.created_offline'    => ['nullable', 'boolean'],
            // ↑ true = order dibuat saat perangkat offline (badge "Offline" di Pesanan)
            'orders.*.tax_rate'           => ['nullable', 'numeric', \Illuminate\Validation\Rule::in([0, Tax::RATE])],
            // ↑ Tarif PPN yang dipakai kasir saat transaksi (uang yang benar-benar diterima)
            'orders.*.items'              => ['required', 'array', 'min:1', 'max:200'],
            'orders.*.items.*.product_id' => ['required', 'integer'],
            'orders.*.items.*.quantity'   => ['required', 'integer', 'min:1', 'max:10000'],
            'orders.*.items.*.price_seen' => ['nullable', 'numeric', 'min:0'],
        ]);

        $results = array_map(
            fn (array $order) => $this->sync->syncOne($order, $user),
            $validated['orders']
        );

        return response()->json([
            'message' => 'Sinkronisasi selesai.',
            'data'    => [
                'results'     => $results,
                'server_time' => now()->toIso8601String(),
            ],
        ]);
    }
}
