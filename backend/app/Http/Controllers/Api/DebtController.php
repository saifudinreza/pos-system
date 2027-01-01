<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Customer;
use App\Models\DebtPayment;
use App\Models\Order;
use App\Models\Shift;
use App\Models\Transaction;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * DebtController, utang pelanggan (kasbon) dan cicilannya.
 *
 * Penjualan kasbon = order 'paid' + transaksi 'settlement' metode 'kasbon'
 * (pendapatan di hari penjualan, bukan uang tunai). Sisa utang = total order
 * dikurangi jumlah debt_payments. Cicilan bukan pendapatan baru.
 * Role: admin, kasir, developer.
 */
class DebtController extends Controller
{
    /**
     * Pelanggan yang masih punya utang.
     * GET /api/debts
     */
    public function index(): JsonResponse
    {
        $customers = Order::kasbon()->outstanding()
            ->with('customer')
            ->withSum('debtPayments as debt_paid', 'amount')
            ->oldest()
            ->get()
            ->groupBy('customer_id')
            ->map(fn ($orders) => [
                'customer_id'  => $orders->first()->customer_id,
                'name'         => $orders->first()->customer?->name,
                'phone'        => $orders->first()->customer?->phone,
                'orders_count' => $orders->count(),
                'remaining'    => (float) $orders->sum(fn ($o) => $o->total - $o->debt_paid),
                'since'        => $orders->first()->created_at->wib()->format('d M Y'),
            ])
            ->sortByDesc('remaining')
            ->values();

        return response()->json([
            'message' => 'Daftar kasbon berhasil diambil.',
            'data'    => $customers,
            'meta'    => ['total_remaining' => (float) $customers->sum('remaining')],
        ]);
    }

    /**
     * Semua pesanan kasbon satu pelanggan + riwayat cicilannya.
     * GET /api/customers/{id}/debts
     */
    public function show(int $id): JsonResponse
    {
        $customer = Customer::find($id);

        // Hanya pelanggan yang punya atau pernah punya kasbon (termasuk yang di-void)
        $hasKasbon = $customer && Order::where('customer_id', $customer->id)
            ->whereHas('transaction', fn ($t) => $t->where('payment_method', 'kasbon'))
            ->exists();

        if (! $hasKasbon) {
            return response()->json(['message' => 'Pelanggan tidak ditemukan.'], 404);
        }

        $orders = Order::kasbon()
            ->where('customer_id', $customer->id)
            ->with(['items.product', 'debtPayments.user'])
            ->latest()
            ->get()
            ->map(fn (Order $order) => [
                'id'           => $order->id,
                'order_number' => $order->order_number,
                'created_at'   => $order->created_at->wib()->format('d M Y H:i'),
                ...$order->kasbonSummary('kasbon'),
                'items'        => $order->items->map(fn ($item) => [
                    'product_name' => $item->product?->name ?? '-',
                    'quantity'     => $item->quantity,
                    'subtotal'     => $item->subtotal,
                ]),
                'payments'     => $order->debtPayments->sortBy('id')->values()
                    ->map(fn (DebtPayment $p) => $this->formatPayment($p)),
            ]);

        return response()->json([
            'message' => 'Detail kasbon berhasil diambil.',
            'data'    => [
                'customer_id' => $customer->id,
                'name'        => $customer->name,
                'phone'       => $customer->phone,
                'remaining'   => (float) $orders->sum('remaining'),
                'orders'      => $orders,
            ],
        ]);
    }

    /**
     * Catat cicilan. Baris order dikunci selama sisa utang dihitung.
     * POST /api/debts/{order}/payments
     *
     * @return JsonResponse 201 / 200 kiriman ulang / 404 / 422
     */
    public function pay(Request $request, int $order): JsonResponse
    {
        $data = $request->validate([
            'amount'     => ['required', 'integer', 'min:1'],
            'method'     => ['required', 'in:cash,qris,transfer'],
            'note'       => ['nullable', 'string', 'max:255'],
            'client_key' => ['required', 'uuid'],
        ], [
            'amount.integer' => 'Nominal cicilan harus rupiah penuh.',
            'amount.min'     => 'Nominal cicilan minimal Rp 1.',
        ]);

        // 3 = ulangi kalau database melaporkan deadlock
        return DB::transaction(function () use ($data, $order, $request) {
            // Semua bacaan di bawah memakai lockForUpdate: di TiDB hanya bacaan
            // berkunci yang melihat cicilan yang baru saja di-commit kasir lain.
            $order  = Order::whereKey($order)->lockForUpdate()->first();
            $method = $order
                ? Transaction::where('order_id', $order->id)->lockForUpdate()->value('payment_method')
                : null;

            if ($method !== 'kasbon' || ! $order->tenant_id) {
                return response()->json(['message' => 'Pesanan kasbon tidak ditemukan.'], 404);
            }

            $existing = DebtPayment::where('tenant_id', $order->tenant_id)
                ->where('client_key', $data['client_key'])
                ->lockForUpdate()
                ->first();

            if ($existing) {
                $same = (int) $existing->order_id === $order->id
                    && (int) $existing->amount === (int) $data['amount']
                    && $existing->method === $data['method'];

                return $same
                    ? $this->paymentResponse($existing, $order, 'Cicilan ini sudah tercatat.', 200)
                    : response()->json(['message' => 'Kunci cicilan sudah dipakai. Tutup form lalu coba lagi.'], 422);
            }

            if ($order->status !== 'paid') {
                return response()->json(['message' => 'Pesanan ini sudah dibatalkan.'], 422);
            }

            $paid      = DebtPayment::where('order_id', $order->id)->lockForUpdate()->get()->sum('amount');
            $remaining = (int) round($order->total - $paid);

            if ($data['amount'] > $remaining) {
                return response()->json([
                    'message' => $remaining > 0
                        ? 'Cicilan melebihi sisa utang (Rp ' . number_format($remaining, 0, ',', '.') . ').'
                        : 'Utang pesanan ini sudah lunas.',
                ], 422);
            }

            $shift = null;
            if ($data['method'] === 'cash') {
                $shift = Shift::where('tenant_id', $order->tenant_id)
                    ->where('status', 'open')
                    ->latest('opened_at')
                    ->lockForUpdate()
                    ->first();

                if (! $shift) {
                    return response()->json([
                        'message'  => 'Belum ada shift yang dibuka. Cicilan tunai masuk kas shift, jadi buka shift dulu.',
                        'no_shift' => true,
                    ], 422);
                }
            }

            $payment = DebtPayment::create([
                'tenant_id'   => $order->tenant_id,
                'customer_id' => $order->customer_id,
                'order_id'    => $order->id,
                'shift_id'    => $shift?->id,
                'user_id'     => $request->user()->id,
                'amount'      => $data['amount'],
                'method'      => $data['method'],
                'note'        => $data['note'] ?? null,
                'client_key'  => $data['client_key'],
            ]);

            return $this->paymentResponse($payment, $order, 'Cicilan berhasil dicatat.', 201);
        }, 3);
    }

    private function paymentResponse(DebtPayment $payment, Order $order, string $message, int $status): JsonResponse
    {
        return response()->json([
            'message' => $message,
            'data'    => [
                ...$this->formatPayment($payment),
                'order_id' => $order->id,
                ...$order->load('debtPayments')->kasbonSummary('kasbon'),
            ],
        ], $status);
    }

    private function formatPayment(DebtPayment $payment): array
    {
        return [
            'payment_id' => $payment->id,
            'amount'     => (float) $payment->amount,
            'method'     => $payment->method,
            'note'       => $payment->note,
            'by'         => $payment->user?->name,
            'created_at' => $payment->created_at->wib()->format('d M Y H:i'),
        ];
    }
}
