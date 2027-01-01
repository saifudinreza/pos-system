<?php

namespace Tests\Feature;

use App\Models\Order;
use App\Models\Tenant;
use App\Models\Transaction;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Issue #92: Pesanan dan Transaksi jadi satu, filter pembayaran di GET /orders. */
class OrderPaymentFilterTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;
    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        [$this->tenant, $this->admin] = $this->makeStore('Toko A');
        Sanctum::actingAs($this->admin);
    }

    private function makeStore(string $name): array
    {
        $tenant = Tenant::create(['name' => $name, 'slug' => str()->slug($name)]);

        return [$tenant, User::factory()->create(['tenant_id' => $tenant->id, 'role' => 'admin'])];
    }

    /** Order + transaksinya; tiap baris transaksi: [metode, status, waktu bayar?]. */
    private function order(array $payments = [], array $attributes = [], ?User $user = null): Order
    {
        $user ??= $this->admin;
        $order = new Order();
        $order->forceFill($attributes + [
            'tenant_id' => $user->tenant_id, 'user_id' => $user->id, 'order_number' => 'ORD-' . str()->random(8),
            'status' => 'paid', 'subtotal' => 1000, 'discount' => 0, 'tax' => 0, 'total' => 1000,
        ])->save();

        foreach ($payments as $i => $payment) {
            Transaction::create([
                'order_id' => $order->id, 'midtrans_order_id' => $order->order_number . '-' . $i,
                'payment_method' => $payment[0], 'status' => $payment[1], 'amount' => 1000,
                'paid_at' => $payment[1] === 'settlement' ? ($payment[2] ?? now()) : null,
            ]);
        }

        return $order;
    }

    private function ids(string $query): array
    {
        return collect($this->getJson("/api/orders?{$query}")->assertOk()->json('data'))
            ->pluck('id')->sort()->values()->all();
    }

    public function test_each_payment_filter_and_orders_without_transaction(): void
    {
        $cash    = $this->order([['cash', 'settlement']]);
        $qris    = $this->order([['qris', 'settlement']]);
        $expired = $this->order([['qris', 'expire']], ['status' => 'cancelled']);
        $none    = $this->order([], ['status' => 'pending']);

        $this->assertSame([$cash->id, $qris->id, $expired->id, $none->id], $this->ids(''));
        $this->assertSame([$cash->id, $qris->id, $expired->id, $none->id], $this->ids('payment_method=&payment_status='));
        $this->assertSame([$cash->id], $this->ids('payment_method=cash'));
        $this->assertSame([$qris->id, $expired->id], $this->ids('payment_method=qris'));
        $this->assertSame([$expired->id], $this->ids('payment_status=expire'));
        $this->assertSame([], $this->ids('payment_method=kasbon'));
    }

    public function test_filter_matches_the_transaction_that_is_displayed(): void
    {
        // Snap ditinggal lalu dibayar tunai: yang mewakili order adalah yang lunas
        $cash = $this->order([[null, 'pending'], ['cash', 'settlement']]);
        // Dua-duanya lunas (pembayaran ganda): yang lebih dulu melunasi
        $twice = $this->order([
            ['qris', 'settlement', now()], ['cash', 'settlement', now()->subHour()],
        ]);
        // Belum ada yang lunas: percobaan terbaru
        $retry = $this->order([['gopay', 'expire'], ['qris', 'pending']], ['status' => 'pending']);

        $this->assertSame([$cash->id, $twice->id], $this->ids('payment_method=cash'));
        $this->assertSame([$retry->id], $this->ids('payment_method=qris'));
        $this->assertSame([], $this->ids('payment_method=gopay'));
        $this->assertSame([$retry->id], $this->ids('payment_status=pending'));

        $shown = collect($this->getJson('/api/orders')->json('data'))->pluck('transaction.payment_method', 'id');
        $this->assertSame('cash', $shown[$cash->id]);
        $this->assertSame('cash', $shown[$twice->id]);
        $this->assertSame('qris', $shown[$retry->id]);

        $this->getJson("/api/orders/{$cash->id}")->assertOk()
            ->assertJsonPath('data.transaction.payment_method', 'cash')
            ->assertJsonCount(2, 'data.transactions')
            ->assertJsonPath('data.transactions.0.status', 'pending');
    }

    public function test_filters_combine_with_pagination(): void
    {
        $match = $this->order([['qris', 'settlement']], ['source' => 'offline', 'created_at' => '2026-03-10 05:00:00']);
        $this->order([['cash', 'settlement']], ['source' => 'offline', 'created_at' => '2026-03-10 05:00:00']);
        $this->order([['qris', 'settlement']], ['source' => 'online', 'created_at' => '2026-03-10 05:00:00']);
        $this->order([['qris', 'settlement']], ['source' => 'offline', 'created_at' => '2026-02-01 05:00:00']);
        $this->order([['qris', 'pending']], ['status' => 'pending', 'source' => 'offline', 'created_at' => '2026-03-10 05:00:00']);

        $query = 'status=paid&payment_method=qris&source=offline&date_from=2026-03-01&date_to=2026-03-31&per_page=1';
        $this->assertSame([$match->id], $this->ids($query));
        $this->getJson("/api/orders?{$query}")->assertJsonPath('meta.total', 1)->assertJsonPath('meta.last_page', 1);
    }

    public function test_payment_filter_stays_inside_the_tenant(): void
    {
        [, $other] = $this->makeStore('Toko B');
        $theirs = $this->order([['qris', 'settlement']], [], $other);
        $mine   = $this->order([['qris', 'settlement']]);

        $this->assertSame([$mine->id], $this->ids('payment_method=qris'));
        $this->assertSame([$mine->id], $this->ids('payment_status=settlement'));
        $this->getJson("/api/orders/{$theirs->id}")->assertNotFound();
    }

    public function test_unknown_payment_filter_is_rejected(): void
    {
        $this->getJson('/api/orders?payment_method=bitcoin')->assertUnprocessable()->assertJsonValidationErrors('payment_method');
        $this->getJson('/api/orders?payment_status=lunas')->assertUnprocessable()->assertJsonValidationErrors('payment_status');
        $this->getJson('/api/orders?payment_method[]=cash')->assertUnprocessable();
    }
}
