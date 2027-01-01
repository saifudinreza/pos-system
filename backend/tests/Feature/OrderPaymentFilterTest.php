<?php

namespace Tests\Feature;

use App\Jobs\SendWhatsAppReceipt;
use App\Models\Customer;
use App\Models\Order;
use App\Models\Shift;
use App\Models\Tenant;
use App\Models\Transaction;
use App\Models\User;
use App\Services\WhatsAppService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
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

    public function test_double_payment_and_leftover_pending_are_marked_in_the_list(): void
    {
        $twice     = $this->order([['cash', 'settlement'], ['qris', 'settlement']]);
        $leftover  = $this->order([[null, 'pending'], ['cash', 'settlement']]);
        $cancelled = $this->order([[null, 'pending']], ['status' => 'cancelled']);
        // Biasa: menunggu bayar, lunas sekali, dan tanpa transaksi
        $waiting = $this->order([[null, 'pending']], ['status' => 'pending']);
        $paid    = $this->order([['qris', 'expire'], ['qris', 'settlement']]);
        $none    = $this->order([], ['status' => 'pending']);

        [, $other] = $this->makeStore('Toko B');
        $this->order([['cash', 'settlement'], ['qris', 'settlement']], [], $other);
        $this->order([[null, 'pending']], [], $other);

        $this->assertSame([$twice->id, $leftover->id, $cancelled->id], $this->ids('payment_check=1'));
        // Bisa digabung dengan filter lain
        $this->assertSame([$cancelled->id], $this->ids('payment_check=1&status=cancelled'));

        $rows = collect($this->getJson('/api/orders?per_page=20')->assertOk()->json('data'))->keyBy('id');
        $this->assertCount(6, $rows);
        $flags = fn (Order $o) => [$rows[$o->id]['settled_count'], $rows[$o->id]['leftover_pending']];
        $this->assertSame([2, false], $flags($twice));
        $this->assertSame([1, true], $flags($leftover));
        $this->assertSame([0, true], $flags($cancelled));
        $this->assertSame([0, false], $flags($waiting));
        $this->assertSame([1, false], $flags($paid));
        $this->assertSame([0, false], $flags($none));
    }

    public function test_shift_report_receipt_and_customer_history_use_the_paying_transaction(): void
    {
        $shift = Shift::create([
            'tenant_id' => $this->tenant->id, 'user_id' => $this->admin->id, 'shift_number' => 1,
            'shift_name' => 'Pagi', 'status' => 'open', 'opened_at' => now(), 'opening_balance' => 0,
        ]);
        $customer = Customer::create(['tenant_id' => $this->tenant->id, 'name' => 'Pelanggan Uji', 'phone' => '6281200000000']);
        // Transaksi tertua (pending) bukan yang mewakili order
        $cash = $this->order([[null, 'pending'], ['cash', 'settlement']],
            ['shift_id' => $shift->id, 'customer_id' => $customer->id, 'customer_phone' => '6281200000000']);
        $kasbon = $this->order([[null, 'pending'], ['kasbon', 'settlement']], ['customer_id' => $customer->id]);

        $this->getJson("/api/shifts/{$shift->id}/report")->assertOk()
            ->assertJsonCount(1, 'data.orders')
            ->assertJsonPath('data.orders.0.payment_method', 'cash');

        $history = collect($this->getJson("/api/customers/{$customer->id}")->assertOk()->json('data.orders'))->keyBy('id');
        $this->assertNull($history[$cash->id]['kasbon']);
        $this->assertEquals(1000, $history[$kasbon->id]['kasbon']['remaining']);

        config(['services.fonnte.token' => 'token-uji']);
        Http::fake(['api.fonnte.com/*' => Http::response(['status' => true])]);
        (new SendWhatsAppReceipt($cash->id))->handle(app(WhatsAppService::class));
        Http::assertSent(fn ($request) => str_contains($request['message'], 'Pembayaran  : Tunai (Lunas)'));
    }

    public function test_date_filter_follows_the_wib_day(): void
    {
        // 00.00 WIB = 17.00 UTC hari sebelumnya
        $at = fn (string $utc) => $this->order([['cash', 'settlement']], ['created_at' => $utc])->id;
        $before = $at('2026-03-09 16:59:59');
        $first  = $at('2026-03-09 17:00:00');
        $last   = $at('2026-03-10 16:59:59');
        $after  = $at('2026-03-10 17:00:00');

        $this->assertSame([$first, $last], $this->ids('date_from=2026-03-10&date_to=2026-03-10'));
        $this->assertSame([$before], $this->ids('date_to=2026-03-09'));
        $this->assertSame([$after], $this->ids('date_from=2026-03-11'));
    }

    public function test_unknown_payment_filter_is_rejected(): void
    {
        $this->getJson('/api/orders?payment_method=bitcoin')->assertUnprocessable()->assertJsonValidationErrors('payment_method');
        $this->getJson('/api/orders?payment_status=lunas')->assertUnprocessable()->assertJsonValidationErrors('payment_status');
        $this->getJson('/api/orders?payment_method[]=cash')->assertUnprocessable();
    }
}
