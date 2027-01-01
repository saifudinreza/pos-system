<?php

namespace Tests\Feature;

use App\Http\Controllers\Api\TransactionController;
use App\Jobs\SendWhatsAppReceipt;
use App\Models\Order;
use App\Models\Product;
use App\Models\Shift;
use App\Models\Tenant;
use App\Models\Transaction;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Issue #139: tagihan digital lama ditutup saat pesanan dilunasi dengan cara lain. */
class CloseDigitalBillTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;
    private User $admin;
    private Product $product;

    /** "METHOD url" setiap panggilan ke Midtrans, berurutan. */
    private array $calls = [];

    /** Dicatat, bukan assert di callback: service menelan semua exception dari Http. */
    private array $violations = [];

    protected function assertPostConditions(): void
    {
        $this->assertSame([], $this->violations);
    }

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        Queue::fake();
        [$this->tenant, $this->admin, $this->product] = $this->makeStore('Toko A');
        Sanctum::actingAs($this->admin);
    }

    private function makeStore(string $name): array
    {
        $tenant  = Tenant::create(['name' => $name, 'slug' => str()->slug($name), 'midtrans_server_key' => "key-{$name}"]);
        $admin   = User::factory()->create(['tenant_id' => $tenant->id, 'role' => 'admin']);
        $cat     = $tenant->categories()->create(['name' => 'Minuman', 'is_active' => true]);
        $product = $tenant->products()->create([
            'category_id' => $cat->id, 'name' => 'Es Teh', 'sku' => 'ET-1',
            'price' => 4000, 'cost' => 2500, 'stock' => 10, 'stock_alert' => 2, 'is_active' => true,
        ]);
        Shift::create([
            'tenant_id' => $tenant->id, 'user_id' => $admin->id, 'shift_number' => 1, 'shift_name' => 'Pagi',
            'status' => 'open', 'opened_at' => now(), 'opening_balance' => 50000,
        ]);

        return [$tenant, $admin, $product];
    }

    private function pending(): Order
    {
        $id = $this->postJson('/api/orders', ['items' => [['product_id' => $this->product->id, 'quantity' => 2]]])
            ->assertCreated()->json('data.id');

        return Order::find($id);
    }

    private function bill(Order $order, string $id = 'MT-1', ?string $token = 'snap-1'): Transaction
    {
        return Transaction::create([
            'order_id' => $order->id, 'midtrans_order_id' => $id, 'snap_token' => $token,
            'status' => 'pending', 'amount' => $order->total,
        ]);
    }

    /**
     * Midtrans tiruan. Kunci: 'status', 'cancel' (Core), 'snap' (cancel halaman).
     * Nilai: array body (HTTP 200), [http, body] lewat reply(), atau daftar berurutan lewat seq.
     */
    private function midtrans(array $replies): void
    {
        Http::fake(function (Request $request) use (&$replies) {
            $url = $request->url();
            $this->calls[] = $request->method() . ' ' . $url;
            if (DB::transactionLevel() !== 1) {
                $this->violations[] = "di dalam DB::transaction: {$url}";
            }

            $kind = str_contains($url, '/snap/') ? 'snap' : (str_ends_with($url, '/status') ? 'status' : 'cancel');
            // Cancel tidak boleh dikirim sebelum pesanan tersimpan lunas
            if ($kind !== 'status' && Order::withoutGlobalScopes()->where('status', 'pending')->exists()) {
                $this->violations[] = "cancel sebelum pesanan lunas: {$url}";
            }

            if (! isset($replies[$kind])) {
                $this->violations[] = "panggilan tak terduga: {$url}";
            }
            $reply = $replies[$kind] ?? [];
            if (is_array($reply) && isset($reply['seq'])) {
                $reply = array_shift($replies[$kind]['seq']);
            }
            if ($reply === 'putus') {
                throw new ConnectionException('timeout');
            }
            [$http, $body] = isset($reply['http']) ? [$reply['http'], $reply['body']] : [200, $reply];

            return Http::response($body, $http);
        });
    }

    private function state(string $status, array $extra = []): array
    {
        return $extra + [
            'status_code' => '200', 'order_id' => 'MT-1', 'transaction_status' => $status,
            'payment_type' => 'qris', 'transaction_id' => 'mid-1',
        ];
    }

    private function notStarted(): array
    {
        return ['status_code' => '404', 'status_message' => "Transaction doesn't exist."];
    }

    private function snapClosed(): array
    {
        return ['canceled_at' => '2027-01-01 10:00:00'];
    }

    private function snapError(string $message, int $http = 400): array
    {
        return ['http' => $http, 'body' => ['error_messages' => [$message]]];
    }

    private function markPaid(Order $order)
    {
        return $this->patchJson("/api/orders/{$order->id}/status", ['status' => 'paid']);
    }

    private function assertPaidAndStockKept(Order $order): void
    {
        $this->assertSame('paid', $order->fresh()->status);
        $this->assertSame(8, $this->product->fresh()->stock);
    }

    private function settlements(Order $order): array
    {
        return Transaction::where('order_id', $order->id)->where('status', 'settlement')
            ->orderBy('id')->pluck('payment_method')->all();
    }

    private function notify(Transaction $bill, string $status): void
    {
        $data = ['order_id' => $bill->midtrans_order_id] + $this->state($status);
        app(TransactionController::class)->applyNotification($bill, new class($data) {
            public function __construct(private array $data) {}
            public function __get($name) { return $this->data[$name] ?? null; }
            public function getResponse() { return (object) $this->data; }
        });
    }

    public function test_no_digital_bill_means_no_midtrans_call(): void
    {
        Http::fake();
        $order = $this->pending();
        $this->bill($order, 'TANPA-TOKEN', null);

        $this->markPaid($order)->assertOk()->assertJsonPath('warning', null);

        Http::assertNothingSent();
        $this->assertPaidAndStockKept($order);
    }

    public function test_unused_snap_page_is_closed(): void
    {
        $this->midtrans(['status' => $this->notStarted(), 'cancel' => $this->notStarted(), 'snap' => $this->snapClosed()]);
        $order = $this->pending();
        $bill  = $this->bill($order);

        $this->markPaid($order)->assertOk()
            ->assertJsonPath('warning', null)
            ->assertJsonPath('data.transaction.payment_method', 'cash');

        $this->assertSame('cancel', $bill->fresh()->status);
        $this->assertPaidAndStockKept($order);
        $this->assertSame(['cash'], $this->settlements($order));
        $this->assertSame([
            'GET https://api.sandbox.midtrans.com/v2/MT-1/status',
            'POST https://api.sandbox.midtrans.com/v2/MT-1/cancel',
            'POST https://app.sandbox.midtrans.com/snap/v1/transactions/snap-1/cancel',
        ], $this->calls);
    }

    public function test_chosen_method_is_cancelled_even_if_snap_cancel_fails(): void
    {
        $this->midtrans(['status' => $this->state('pending'), 'cancel' => $this->state('cancel'), 'snap' => 'putus']);
        $order = $this->pending();
        $bill  = $this->bill($order);

        $this->markPaid($order)->assertOk()->assertJsonPath('warning', null);

        $this->assertSame('cancel', $bill->fresh()->status);
        $this->assertPaidAndStockKept($order);
    }

    public function test_only_the_owning_store_key_and_mode_are_used(): void
    {
        $this->makeStore('Toko B');
        config(['services.midtrans.is_production' => false]);
        $this->tenant->update(['midtrans_is_production' => true]);
        $this->midtrans(['status' => $this->state('pending'), 'cancel' => $this->state('cancel'), 'snap' => $this->snapClosed()]);
        $order = $this->pending();
        $this->bill($order);

        $this->markPaid($order)->assertOk();

        Http::assertSentCount(3);
        Http::assertNotSent(fn (Request $r) => $r->header('Authorization')[0] !== 'Basic ' . base64_encode('key-Toko A:'));
        foreach ($this->calls as $call) {
            $this->assertMatchesRegularExpression('#https://(api|app)\.midtrans\.com/#', $call);
        }
    }

    public function test_already_paid_digitally_rejects_the_cash(): void
    {
        $this->midtrans(['status' => $this->state('settlement')]);
        $order = $this->pending();
        $bill  = $this->bill($order);

        $this->markPaid($order)->assertStatus(409)
            ->assertJsonPath('already_paid_digital', true)
            ->assertJsonPath('data.status', 'paid')
            ->assertJsonPath('data.transaction.payment_method', 'qris');

        $this->assertSame(['qris'], $this->settlements($order));
        $this->assertSame(1, Transaction::where('order_id', $order->id)->count());
        $this->assertSame('settlement', $bill->fresh()->status);
        $this->assertPaidAndStockKept($order);
        Queue::assertPushed(SendWhatsAppReceipt::class, 1);
    }

    public function test_connection_failure_does_not_block_the_sale(): void
    {
        $this->midtrans(['status' => 'putus', 'cancel' => 'putus']);
        $order  = $this->pending();
        $first  = $this->bill($order);
        $second = $this->bill($order, 'MT-2', 'snap-2');

        $res = $this->markPaid($order)->assertOk();

        $this->assertStringContainsString('belum bisa ditutup', $res->json('warning'));
        $this->assertSame('pending', $first->fresh()->status);
        $this->assertSame('pending', $second->fresh()->status);
        $this->assertPaidAndStockKept($order);
        $this->assertCount(2, $this->calls); // tagihan kedua tidak dicoba
    }

    public function test_rejected_key_or_server_error_gives_warning(): void
    {
        foreach ([['http' => 200, 'body' => ['status_code' => '401']], ['http' => 500, 'body' => []]] as $i => $reply) {
            Http::swap(new \Illuminate\Http\Client\Factory);
            Http::preventStrayRequests();
            $this->midtrans(['status' => $reply, 'cancel' => $reply]);
            $order = $this->pending();
            $bill  = $this->bill($order, "MT-E{$i}");

            $res = $this->markPaid($order)->assertOk();

            $this->assertStringContainsString('belum bisa ditutup', $res->json('warning'));
            $this->assertSame('pending', $bill->fresh()->status);
            $this->assertSame('paid', $order->fresh()->status);
        }
    }

    public function test_token_not_found_counts_as_closed_only_after_seven_days(): void
    {
        $this->midtrans([
            'status' => $this->notStarted(), 'cancel' => $this->notStarted(),
            'snap' => $this->snapError('token not found', 404),
        ]);

        $young = $this->pending();
        $fresh = $this->bill($young);
        $this->assertNotNull($this->markPaid($young)->assertOk()->json('warning'));
        $this->assertSame('pending', $fresh->fresh()->status);

        $old  = $this->pending();
        $aged = $this->bill($old, 'MT-2', 'snap-2');
        $aged->forceFill(['created_at' => now()->subDays(8)])->save();
        $this->markPaid($old)->assertOk()->assertJsonPath('warning', null);
        $this->assertSame('cancel', $aged->fresh()->status);
    }

    public function test_already_canceled_snap_page_counts_as_closed(): void
    {
        $this->midtrans([
            'status' => $this->notStarted(), 'cancel' => $this->notStarted(),
            'snap' => $this->snapError('Transaction already canceled'),
        ]);
        $order = $this->pending();
        $bill  = $this->bill($order);

        $this->markPaid($order)->assertOk()->assertJsonPath('warning', null);
        $this->assertSame('cancel', $bill->fresh()->status);
    }

    public function test_method_chosen_during_snap_cancel_is_cancelled_in_core(): void
    {
        $this->midtrans([
            'status' => $this->notStarted(),
            'cancel' => ['seq' => [$this->notStarted(), $this->state('cancel')]],
            'snap'   => $this->snapError('Transaction on progress'),
        ]);
        $order = $this->pending();
        $bill  = $this->bill($order);

        $this->markPaid($order)->assertOk()->assertJsonPath('warning', null);

        $this->assertSame('cancel', $bill->fresh()->status);
        $this->assertCount(5, $this->calls); // termasuk menutup halaman Snap lagi
    }

    public function test_payment_during_snap_cancel_is_reported_as_double(): void
    {
        $this->midtrans([
            'status' => ['seq' => [$this->notStarted(), $this->state('settlement')]],
            'cancel' => ['seq' => [$this->notStarted(), ['status_code' => '412']]],
            'snap'   => $this->snapError('Transaction is on progress'),
        ]);
        $order = $this->pending();
        $this->bill($order);

        $res = $this->markPaid($order)->assertOk();

        $this->assertStringContainsString('Kembalikan salah satu', $res->json('warning'));
        $this->assertSame(['qris', 'cash'], $this->settlements($order));
    }

    public function test_stale_page_cannot_mark_a_digitally_paid_order(): void
    {
        Http::fake();
        $order = $this->pending();
        $this->notify($this->bill($order), 'settlement');

        $this->markPaid($order)->assertStatus(409)
            ->assertJsonPath('already_paid_digital', true)
            ->assertJsonPath('data.transaction.payment_method', 'qris');

        $this->assertSame(['qris'], $this->settlements($order));
        Queue::assertPushed(SendWhatsAppReceipt::class, 1);
        Http::assertNothingSent();
    }

    public function test_webhook_during_the_status_check_is_reported(): void
    {
        $order = $this->pending();
        $bill  = $this->bill($order);
        Http::fake(function () use ($bill) {
            $this->notify($bill, 'settlement');
            throw new ConnectionException('timeout');
        });

        $this->markPaid($order)->assertStatus(409)->assertJsonPath('already_paid_digital', true);

        $this->assertSame(['qris'], $this->settlements($order));
        Queue::assertPushed(SendWhatsAppReceipt::class, 1);
    }

    public function test_marking_a_cash_order_twice_is_still_accepted(): void
    {
        Http::fake();
        $order = $this->pending();

        $this->markPaid($order)->assertOk();
        $this->markPaid($order)->assertOk()->assertJsonPath('warning', null);

        // Baris lama: tunai yang menimpa transaksi Midtrans
        Transaction::where('order_id', $order->id)->update(['snap_token' => 'snap-lama']);
        $this->markPaid($order)->assertOk();
        $this->assertSame(['cash'], $this->settlements($order));
    }

    public function test_unreadable_reply_is_not_treated_as_closed(): void
    {
        $this->midtrans(['status' => [], 'cancel' => []]);
        $order = $this->pending();
        $bill  = $this->bill($order);

        $this->assertNotNull($this->markPaid($order)->assertOk()->json('warning'));
        $this->assertSame('pending', $bill->fresh()->status);
    }

    public function test_database_error_while_closing_still_answers_paid(): void
    {
        $this->midtrans(['status' => $this->notStarted(), 'cancel' => $this->notStarted(), 'snap' => $this->snapClosed()]);
        $order = $this->pending();
        $bill  = $this->bill($order);
        DB::listen(function ($query) {
            if (preg_match('/^update .transactions./', $query->sql)) { // kutip SQLite dan MySQL berbeda
                throw new \RuntimeException('koneksi putus');
            }
        });

        $res = $this->markPaid($order)->assertOk();

        $this->assertStringContainsString('belum bisa ditutup', $res->json('warning'));
        $this->assertSame('paid', $order->fresh()->status);
        Queue::assertPushed(SendWhatsAppReceipt::class, 1);
    }

    public function test_payment_in_between_is_recorded_as_double(): void
    {
        $this->midtrans([
            'status' => ['seq' => [$this->state('pending'), $this->state('settlement')]],
            'cancel' => ['status_code' => '412'],
        ]);
        $order = $this->pending();
        $this->bill($order);

        $res = $this->markPaid($order)->assertOk();

        $this->assertStringContainsString('Kembalikan salah satu', $res->json('warning'));
        $this->assertSame(['qris', 'cash'], $this->settlements($order));
        $this->assertPaidAndStockKept($order);
    }

    public function test_double_payment_recorded_first_by_the_webhook_still_warns(): void
    {
        Http::fake();
        $order = $this->pending();
        $bill  = $this->bill($order);
        Transaction::create([
            'order_id' => $order->id, 'midtrans_order_id' => 'TUNAI', 'status' => 'settlement',
            'payment_method' => 'cash', 'amount' => $order->total, 'paid_at' => now(),
        ]);
        $order->update(['status' => 'paid']);
        $this->notify($bill, 'settlement');

        $warning = app(\App\Services\MidtransBillService::class)->closePending($order);

        $this->assertStringContainsString('Kembalikan salah satu', $warning);
        Http::assertNothingSent();
    }

    public function test_412_on_a_dead_bill_counts_as_closed(): void
    {
        $this->midtrans(['status' => $this->state('expire'), 'cancel' => ['status_code' => '412']]);
        $order = $this->pending();
        $bill  = $this->bill($order);

        $this->markPaid($order)->assertOk()->assertJsonPath('warning', null);
        $this->assertSame('cancel', $bill->fresh()->status);
    }

    public function test_challenged_card_does_not_cancel_the_order(): void
    {
        $this->midtrans([
            'status' => $this->state('capture', ['fraud_status' => 'challenge']),
            'cancel' => ['status_code' => '412'],
        ]);
        $order = $this->pending();
        $bill  = $this->bill($order);

        $this->assertNotNull($this->markPaid($order)->assertOk()->json('warning'));

        $this->assertSame('pending', $bill->fresh()->status);
        $this->assertSame(['cash'], $this->settlements($order));
        $this->assertPaidAndStockKept($order);
    }

    public function test_late_cancel_webhook_keeps_the_order_paid(): void
    {
        $this->midtrans(['status' => $this->state('pending'), 'cancel' => $this->state('cancel'), 'snap' => $this->snapClosed()]);
        $order = $this->pending();
        $bill  = $this->bill($order);
        $this->markPaid($order)->assertOk();

        $this->notify($bill, 'cancel');
        $this->notify($bill, 'expire');

        $this->assertPaidAndStockKept($order);
        $this->assertSame(['cash'], $this->settlements($order));
    }

    public function test_pay_cash_creates_its_own_row_and_closes_the_bill(): void
    {
        $this->midtrans(['status' => $this->notStarted(), 'cancel' => $this->notStarted(), 'snap' => $this->snapClosed()]);
        $order = $this->pending();
        $bill  = $this->bill($order);

        $res = $this->postJson('/api/transactions/cash', ['order_id' => $order->id, 'amount_tendered' => 50000])
            ->assertOk()
            ->assertJsonPath('warning', null)
            ->assertJsonPath('data.payment_method', 'cash')
            ->assertJsonPath('data.status', 'settlement');

        $this->assertNotSame($bill->id, $res->json('data.id'));
        $this->assertStringStartsWith("{$order->order_number}-cash-", $res->json('data.midtrans_order_id'));
        $this->assertSame('cancel', $bill->fresh()->status);
        $this->assertSame('MT-1', $bill->fresh()->midtrans_order_id);
        $this->assertPaidAndStockKept($order);
    }

    public function test_pay_cash_warns_when_the_bill_stays_open(): void
    {
        $this->midtrans(['status' => 'putus', 'cancel' => 'putus']);
        $order = $this->pending();
        $this->bill($order);

        $res = $this->postJson('/api/transactions/cash', ['order_id' => $order->id])->assertOk();

        $this->assertStringContainsString('belum bisa ditutup', $res->json('warning'));
        $this->assertSame(['cash'], $this->settlements($order));
    }

    public function test_pay_cash_rejects_an_already_paid_bill(): void
    {
        $this->midtrans(['status' => $this->state('capture', ['fraud_status' => 'accept', 'payment_type' => 'credit_card'])]);
        $order = $this->pending();
        $this->bill($order);

        $this->postJson('/api/transactions/cash', ['order_id' => $order->id])->assertStatus(409)
            ->assertJsonPath('already_paid_digital', true)
            ->assertJsonPath('data.payment_method', 'credit_card');

        $this->assertSame(['credit_card'], $this->settlements($order));
        $this->assertPaidAndStockKept($order);
    }

    public function test_cancelling_an_order_does_not_call_midtrans(): void
    {
        Http::fake();
        $order = $this->pending();
        $this->bill($order);

        $this->patchJson("/api/orders/{$order->id}/status", ['status' => 'cancelled'])->assertOk();

        Http::assertNothingSent();
    }

    public function test_other_store_order_sends_nothing(): void
    {
        Http::fake();
        $order = $this->pending();
        $bill  = $this->bill($order);
        [, $adminB] = $this->makeStore('Toko B');
        Sanctum::actingAs($adminB);

        $this->markPaid($order)->assertNotFound();
        $this->postJson('/api/transactions/cash', ['order_id' => $order->id])->assertNotFound();

        Http::assertNothingSent();
        $this->assertSame('pending', $bill->fresh()->status);
    }
}
