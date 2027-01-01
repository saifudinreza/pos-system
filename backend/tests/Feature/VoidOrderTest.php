<?php

namespace Tests\Feature;

use App\Jobs\SendWhatsAppReceipt;
use App\Models\AuditLog;
use App\Models\InventoryMovement;
use App\Models\Order;
use App\Models\Product;
use App\Models\Shift;
use App\Models\Tenant;
use App\Models\Transaction;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Queue;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Issue #87: void pesanan lunas wajib PIN toko dan alasan. */
class VoidOrderTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;
    private User $admin;
    private Product $product;
    private Shift $shift;

    protected function setUp(): void
    {
        parent::setUp();
        [$this->tenant, $this->admin, $this->product, $this->shift] = $this->makeStore('Toko A');
        Sanctum::actingAs($this->admin);
    }

    private function makeStore(string $name): array
    {
        $tenant  = Tenant::create(['name' => $name, 'slug' => str()->slug($name), 'void_pin' => Hash::make('123456')]);
        $admin   = User::factory()->create(['tenant_id' => $tenant->id, 'role' => 'admin']);
        $cat     = $tenant->categories()->create(['name' => 'Minuman', 'is_active' => true]);
        $product = $tenant->products()->create([
            'category_id' => $cat->id, 'name' => 'Es Teh', 'sku' => 'ET-1',
            'price' => 4000, 'cost' => 2500, 'stock' => 10, 'stock_alert' => 2, 'is_active' => true,
        ]);
        $shift = Shift::create([
            'tenant_id' => $tenant->id, 'user_id' => $admin->id, 'shift_number' => 1, 'shift_name' => 'Pagi',
            'status' => 'open', 'opened_at' => now(), 'opening_balance' => 50000,
        ]);

        return [$tenant, $admin, $product, $shift];
    }

    private function pending(int $qty = 2): Order
    {
        $id = $this->postJson('/api/orders', ['items' => [['product_id' => $this->product->id, 'quantity' => $qty]]])
            ->assertCreated()->json('data.id');

        return Order::find($id);
    }

    private function sell(int $qty = 2): Order
    {
        $order = $this->pending($qty);
        $this->patchJson("/api/orders/{$order->id}/status", ['status' => 'paid', 'payment_method' => 'cash'])->assertOk();

        return $order->fresh();
    }

    private function void(Order $order, array $body = [])
    {
        return $this->postJson("/api/orders/{$order->id}/void", $body + ['pin' => '123456', 'reason' => 'Salah input']);
    }

    private function actingAsRole(string $role): User
    {
        $user = User::factory()->create(['tenant_id' => $this->tenant->id, 'role' => $role]);
        Sanctum::actingAs($user);

        return $user;
    }

    private function assertStillPaid(Order $order): void
    {
        $this->assertSame('paid', $order->fresh()->status);
        $this->assertSame(8, $this->product->fresh()->stock);
    }

    public function test_void_restores_stock_and_is_recorded(): void
    {
        $order = $this->sell();

        $res = $this->void($order)->assertOk()->assertJsonPath('data.status', 'cancelled');

        $this->assertStringNotContainsString('void_pin', $res->getContent());
        $order->refresh();
        $this->assertSame('Salah input', $order->void_reason);
        $this->assertSame($this->admin->id, $order->voided_by);
        $this->assertNotNull($order->voided_at);
        $this->assertSame(10, $this->product->fresh()->stock);
        $this->assertSame(1, InventoryMovement::where('type', 'cancel')->count());
        $this->assertSame(1, AuditLog::where('action', 'voided')->count());
    }

    public function test_cashier_can_void_with_pin(): void
    {
        $order  = $this->sell();
        $kasir  = $this->actingAsRole('kasir');

        $this->void($order)->assertOk();
        $this->assertSame($kasir->id, $order->fresh()->voided_by);
    }

    public function test_user_role_is_rejected(): void
    {
        $order = $this->sell();
        $this->actingAsRole('user');

        $this->void($order)->assertForbidden();
        $this->assertStillPaid($order);
    }

    public function test_wrong_or_empty_input_is_rejected(): void
    {
        $order = $this->sell();

        $this->void($order, ['pin' => '000000'])->assertStatus(422);
        $this->void($order, ['pin' => ''])->assertStatus(422);
        $this->void($order, ['reason' => ''])->assertStatus(422);
        $this->void($order, ['reason' => str_repeat('a', 256)])->assertStatus(422);
        $this->assertStillPaid($order);
    }

    public function test_pin_not_set_is_rejected(): void
    {
        $order = $this->sell();
        $this->tenant->update(['void_pin' => null]);

        $this->void($order)->assertStatus(422)->assertJsonFragment(['pin_not_set' => true]);
        $this->assertStillPaid($order);
    }

    public function test_other_store_order_is_not_found(): void
    {
        $order = $this->sell();
        [, $otherAdmin] = $this->makeStore('Toko B');
        Sanctum::actingAs($otherAdmin);

        $this->void($order)->assertNotFound();
        $this->assertSame('paid', Order::withoutGlobalScopes()->find($order->id)->status);
    }

    public function test_double_void_restores_stock_once(): void
    {
        $order = $this->sell();

        $this->void($order)->assertOk();
        $this->void($order)->assertStatus(422);

        $this->assertSame(10, $this->product->fresh()->stock);
        $this->assertSame(1, InventoryMovement::where('type', 'cancel')->count());
    }

    public function test_pending_order_cannot_be_voided(): void
    {
        $order = $this->pending();

        $this->void($order)->assertStatus(422);
        $this->assertSame('pending', $order->fresh()->status);
    }

    public function test_closed_shift_cannot_be_voided_but_no_shift_can(): void
    {
        $order = $this->sell();
        $this->shift->update(['status' => 'closed']);

        $this->void($order)->assertStatus(422);
        $this->assertStillPaid($order);

        $order->forceFill(['shift_id' => null])->save();
        $this->void($order)->assertOk();
    }

    public function test_report_and_shift_cash_drop_after_void(): void
    {
        $order = $this->sell();
        $this->void($order)->assertOk();

        $today = \App\Support\BusinessTime::today();
        $this->getJson("/api/reports/sales?date_from={$today}&date_to={$today}")
            ->assertOk()->assertJsonPath('data.summary.total_revenue', 0);

        $this->postJson("/api/shifts/{$this->shift->id}/close", ['closing_balance' => 50000])->assertOk();
        $this->assertEquals(50000, $this->shift->fresh()->expected_balance);
    }

    public function test_attempts_are_limited(): void
    {
        $order = $this->sell();

        for ($i = 0; $i < 5; $i++) {
            $this->void($order, ['pin' => '000000'])->assertStatus(422);
        }
        $this->void($order)->assertStatus(429);
        $this->assertStillPaid($order);
    }

    // ── jalur lama tidak boleh melewati PIN ──

    public function test_status_endpoint_cannot_bypass_pin(): void
    {
        $order = $this->sell();

        foreach (['cancelled', 'pending'] as $status) {
            $this->patchJson("/api/orders/{$order->id}/status", ['status' => $status])->assertStatus(422);
        }
        $this->assertStillPaid($order);
    }

    public function test_cancelled_order_cannot_be_changed(): void
    {
        $order = $this->sell();
        $this->void($order)->assertOk();

        foreach (['paid', 'pending', 'cancelled'] as $status) {
            $this->patchJson("/api/orders/{$order->id}/status", ['status' => $status])->assertStatus(422);
        }
        $this->assertSame('cancelled', $order->fresh()->status);
        $this->assertSame(10, $this->product->fresh()->stock);
    }

    public function test_leftover_pending_transaction_cannot_cancel_paid_order(): void
    {
        $order = $this->pending();
        $leftover = Transaction::create([
            'order_id' => $order->id, 'midtrans_order_id' => 'MT-1', 'status' => 'pending', 'amount' => $order->total,
        ]);
        $this->patchJson("/api/orders/{$order->id}/status", ['status' => 'paid'])->assertOk();

        $this->patchJson("/api/transactions/{$leftover->id}/cancel")->assertOk();

        $this->assertStillPaid($order);
    }

    // ── notifikasi Midtrans (sesudah diverifikasi SDK) ──

    private function notify(Transaction $trx, string $status, ?string $orderId = null, string $type = 'qris'): void
    {
        $data = [
            'order_id' => $orderId ?? $trx->midtrans_order_id, 'transaction_status' => $status,
            'payment_type' => $type, 'fraud_status' => 'accept', 'transaction_id' => 'mid-1',
        ];
        $notification = new class($data) {
            public function __construct(private array $data) {}
            public function __get($name) { return $this->data[$name] ?? null; }
            public function getResponse() { return (object) $this->data; }
        };

        app(\App\Http\Controllers\Api\TransactionController::class)->applyNotification($trx, $notification);
    }

    private function midtrans(Order $order, string $id = 'MT-1'): Transaction
    {
        return Transaction::create([
            'order_id' => $order->id, 'midtrans_order_id' => $id, 'status' => 'pending', 'amount' => $order->total,
        ]);
    }

    public function test_settlement_pays_and_later_cancel_from_midtrans_restores_stock_once(): void
    {
        Queue::fake();
        $order = $this->pending();
        $trx   = $this->midtrans($order);

        $this->notify($trx, 'settlement');
        $this->notify($trx, 'settlement');
        $this->assertStillPaid($order);
        $this->assertSame('settlement', $trx->fresh()->status);
        Queue::assertPushed(SendWhatsAppReceipt::class, 1);

        $this->notify($trx, 'cancel');
        $this->notify($trx, 'cancel');
        $this->assertSame('cancelled', $order->fresh()->status);
        $this->assertSame(10, $this->product->fresh()->stock);
    }

    public function test_every_midtrans_method_settles_the_order(): void
    {
        Queue::fake();
        foreach (['shopeepay' => 'shopeepay', 'echannel' => 'echannel', 'cstore' => 'cstore', 'metode_baru' => 'other'] as $type => $saved) {
            $order = $this->pending(1);
            $trx   = $this->midtrans($order, "MT-{$type}");

            $this->notify($trx, 'settlement', null, $type);

            $this->assertSame('paid', $order->fresh()->status);
            $this->assertSame($saved, $trx->fresh()->payment_method);
        }
    }

    public function test_expired_payment_cancels_pending_order(): void
    {
        $order = $this->pending();
        $this->notify($this->midtrans($order), 'expire');

        $this->assertSame('cancelled', $order->fresh()->status);
        $this->assertSame(10, $this->product->fresh()->stock);
    }

    public function test_expired_leftover_does_not_cancel_paid_order(): void
    {
        $order = $this->pending();
        $trx   = $this->midtrans($order);
        $this->patchJson("/api/orders/{$order->id}/status", ['status' => 'paid'])->assertOk();

        $this->notify($trx, 'expire');

        $this->assertStillPaid($order);
        $this->assertSame('expire', $trx->fresh()->status);
    }

    public function test_refunded_double_payment_does_not_cancel_paid_order(): void
    {
        $order = $this->pending();
        $trx   = $this->midtrans($order);
        $this->patchJson("/api/orders/{$order->id}/status", ['status' => 'paid'])->assertOk();

        $this->notify($trx, 'settlement');
        $this->notify($trx, 'pending'); // terlambat, diabaikan
        $this->assertSame('settlement', $trx->fresh()->status);
        $this->notify($trx, 'cancel');

        $this->assertStillPaid($order);
    }

    public function test_late_settlement_does_not_revive_voided_order(): void
    {
        Queue::fake();
        $order = $this->pending();
        $trx   = $this->midtrans($order);
        $this->patchJson("/api/orders/{$order->id}/status", ['status' => 'paid'])->assertOk();
        $this->void($order)->assertOk();

        $this->notify($trx, 'settlement');

        $this->assertSame('cancelled', $order->fresh()->status);
        $this->assertSame('settlement', $trx->fresh()->status); // uangnya tetap tercatat
        $this->assertSame(10, $this->product->fresh()->stock);
        $this->void($order)->assertStatus(422);
    }

    public function test_notification_for_another_payment_is_ignored(): void
    {
        $order = $this->pending();
        $trx   = $this->midtrans($order);
        $this->notify($trx, 'settlement', 'MT-LAIN');
        $this->assertSame('pending', $order->fresh()->status);

        $this->notify($trx, 'settlement');
        $this->notify($trx, 'expire', 'MT-LAIN');
        $this->assertStillPaid($order);
    }

    public function test_other_store_transaction_is_not_found(): void
    {
        $trx = $this->midtrans($this->pending());
        [, $adminB] = $this->makeStore('Toko B');
        Sanctum::actingAs($adminB);

        $this->getJson("/api/transactions/{$trx->id}")->assertNotFound();
        $this->patchJson("/api/transactions/{$trx->id}/cancel")->assertNotFound();
        $this->assertSame('pending', $trx->fresh()->status);
    }

    public function test_void_trace_is_visible_and_wrong_pin_is_logged(): void
    {
        $order = $this->sell();
        $this->void($order, ['pin' => '000000'])->assertStatus(422);
        $this->assertSame(1, AuditLog::where('action', 'void_failed')->where('entity_id', $order->id)->count());

        $this->void($order)->assertOk();
        $this->getJson("/api/orders/{$order->id}")->assertOk()
            ->assertJsonPath('data.void.reason', 'Salah input')
            ->assertJsonPath('data.void.by', $this->admin->name);
    }

    // ── atur PIN ──

    public function test_admin_sets_pin_and_it_is_never_returned(): void
    {
        $res = $this->putJson('/api/profile', ['void_pin' => '654321'])
            ->assertOk()->assertJsonPath('data.void_pin_set', true);

        $this->assertStringNotContainsString('654321', $res->getContent());
        $this->assertTrue(Hash::check('654321', $this->tenant->fresh()->void_pin));
        $this->assertArrayNotHasKey('void_pin', $this->tenant->fresh()->toArray());

        $this->putJson('/api/profile', ['void_pin' => '', 'name' => 'Baru'])->assertOk();
        $this->assertTrue(Hash::check('654321', $this->tenant->fresh()->void_pin));

        foreach (['12345', '1234567', 'abcdef'] as $bad) {
            $this->putJson('/api/profile', ['void_pin' => $bad])->assertStatus(422);
        }
    }

    public function test_cashier_cannot_change_pin(): void
    {
        $this->actingAsRole('kasir');

        $this->putJson('/api/profile', ['void_pin' => '654321'])->assertOk();
        $this->assertTrue(Hash::check('123456', $this->tenant->fresh()->void_pin));
        $this->getJson('/api/me')->assertOk()->assertJsonPath('data.void_pin_set', true)
            ->assertJsonMissingPath('data.void_pin');
    }
}
