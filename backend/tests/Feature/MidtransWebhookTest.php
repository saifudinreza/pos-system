<?php

namespace Tests\Feature;

use App\Jobs\SendWhatsAppReceipt;
use App\Models\Order;
use App\Models\Shift;
use App\Models\Subscription;
use App\Models\Tenant;
use App\Models\Transaction;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Queue;
use Laravel\Sanctum\Sanctum;
use Midtrans\MT_Tests;
use Tests\Support\PhpInputStub;
use Tests\Support\StubsMidtrans;
use Tests\TestCase;

/** Issue #102: alur Midtrans dari ujung ke ujung, tanpa jaringan. */
class MidtransWebhookTest extends TestCase
{
    use RefreshDatabase, StubsMidtrans;

    protected function setUp(): void
    {
        parent::setUp();
        Queue::fake();
    }

    /** @return array{0: Tenant, 1: User, 2: Order} */
    private function store(string $slug, ?string $serverKey = null): array
    {
        $tenant = Tenant::create(['name' => $slug, 'slug' => $slug, 'midtrans_server_key' => $serverKey]);
        $admin  = User::factory()->create(['tenant_id' => $tenant->id, 'role' => 'admin', 'subscription_plan' => 'pro']);
        $order  = Order::create([
            'tenant_id' => $tenant->id, 'user_id' => $admin->id, 'order_number' => 'ORD-' . $slug,
            'status' => 'pending', 'subtotal' => 10000, 'tax' => 0, 'total' => 10000,
        ]);

        return [$tenant, $admin, $order];
    }

    private function pendingPayment(Order $order): Transaction
    {
        return Transaction::create([
            'order_id' => $order->id, 'midtrans_order_id' => $order->order_number . '-1',
            'status' => 'pending', 'amount' => $order->total,
        ]);
    }

    private function notify(string $url, string $midtransOrderId, array $status = [])
    {
        MT_Tests::$stubHttpResponse = json_encode($status + [
            'status_code' => '200', 'order_id' => $midtransOrderId, 'transaction_id' => 'trx-tes',
            'transaction_status' => 'settlement', 'payment_type' => 'qris',
        ]);
        $body = json_encode(['order_id' => $midtransOrderId, 'transaction_id' => 'trx-tes']);

        return PhpInputStub::with($body, fn () => $this->postJson($url, json_decode($body, true)));
    }

    public function test_webhook_verifies_with_the_key_of_the_store_that_owns_the_order(): void
    {
        [, , $orderA] = $this->store('toko-a', 'kunci-toko-a');
        [, , $orderB] = $this->store('toko-b', 'kunci-toko-b');
        $trxA = $this->pendingPayment($orderA);
        $trxB = $this->pendingPayment($orderB);

        $this->notify('/api/webhook/midtrans', $trxB->midtrans_order_id)->assertOk();

        $this->assertSame('kunci-toko-b', MT_Tests::$lastHttpRequest['server_key']);
        $this->assertSame('paid', $orderB->fresh()->status);
        $this->assertSame('settlement', $trxB->fresh()->status);
        $this->assertSame('pending', $orderA->fresh()->status);
        $this->assertSame('pending', $trxA->fresh()->status);
        Queue::assertPushed(SendWhatsAppReceipt::class, fn ($job) => $job->getOrderId() === $orderB->id);
        Queue::assertPushed(SendWhatsAppReceipt::class, 1);
    }

    public function test_webhook_falls_back_to_the_platform_key(): void
    {
        [, , $order] = $this->store('toko-a');

        $this->notify('/api/webhook/midtrans', $this->pendingPayment($order)->midtrans_order_id)->assertOk();

        $this->assertSame(config('services.midtrans.server_key'), MT_Tests::$lastHttpRequest['server_key']);
        $this->assertSame('paid', $order->fresh()->status);
    }

    public function test_webhook_that_midtrans_does_not_confirm_changes_nothing(): void
    {
        [, , $order] = $this->store('toko-a', 'kunci-toko-a');
        $trx = $this->pendingPayment($order);

        $this->notify('/api/webhook/midtrans', $trx->midtrans_order_id, ['status_code' => '401'])->assertStatus(500);

        $this->assertSame('pending', $order->fresh()->status);
        $this->assertSame('pending', $trx->fresh()->status);
        Queue::assertNothingPushed();
    }

    public function test_webhook_for_an_unknown_order_never_calls_midtrans(): void
    {
        $this->notify('/api/webhook/midtrans', 'tidak-ada')->assertOk();

        $this->assertNull(MT_Tests::$lastHttpRequest);
    }

    public function test_digital_payment_uses_the_key_of_the_own_store(): void
    {
        [$tenant, $admin, $order] = $this->store('toko-a', 'kunci-toko-a');
        Shift::create([
            'tenant_id' => $tenant->id, 'user_id' => $admin->id, 'shift_number' => 1, 'shift_name' => 'Pagi',
            'status' => 'open', 'opened_at' => now(), 'opening_balance' => 0,
        ]);
        Sanctum::actingAs($admin);

        $this->postJson('/api/transactions', ['order_id' => $order->id])
            ->assertCreated()->assertJsonPath('snap_token', 'snap-tes');

        $this->assertSame('kunci-toko-a', MT_Tests::$lastHttpRequest['server_key']);
        $this->assertSame('pending', $order->fresh()->status);
    }

    public function test_subscription_initiate_cancel_and_webhook(): void
    {
        [, $adminA] = $this->store('toko-a');
        [, $adminB] = $this->store('toko-b');
        $adminA->update(['subscription_plan' => 'free']);
        $kasirA = User::factory()->create(['tenant_id' => $adminA->tenant_id, 'role' => 'kasir']);
        $other  = Subscription::create([
            'user_id' => $adminB->id, 'plan' => 'pro', 'billing_cycle' => 'monthly', 'amount' => 129000,
            'status' => 'pending', 'midtrans_order_id' => 'SUB-PRO-LAIN',
        ]);
        Sanctum::actingAs($adminA);
        $body = ['plan' => 'pro', 'billing_cycle' => 'monthly', 'name' => 'Pembeli Tes'];

        $this->postJson('/api/subscription/initiate', $body)->assertCreated()->assertJsonPath('amount', 129000);
        $this->postJson('/api/subscription/cancel-pending')->assertOk();
        $this->assertSame('cancelled', Subscription::where('user_id', $adminA->id)->sole()->status);

        sleep(1); // order_id langganan memakai detik, harus beda
        $orderId = $this->postJson('/api/subscription/initiate', $body)->assertCreated()->json('order_id');
        $this->app['auth']->forgetGuards();
        $this->notify('/api/webhook/midtrans-subscription', $orderId)->assertOk();

        $this->assertSame('pro', $adminA->fresh()->subscription_plan);
        $this->assertSame('pro', $kasirA->fresh()->subscription_plan);
        $this->assertSame('pending', $other->fresh()->status);
    }
}
