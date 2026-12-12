<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\OfflineOrderSyncService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * SyncController, endpoint sinkronisasi kasir offline (PWA).
 *
 * POST /api/sync/orders  (role admin, kasir, developer yang punya toko)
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
            'orders.*.amount_tendered'    => ['nullable', 'numeric', 'min:0'],
            'orders.*.customer_phone'     => ['nullable', 'string', 'max:20'],
            'orders.*.notes'              => ['nullable', 'string', 'max:500'],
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
