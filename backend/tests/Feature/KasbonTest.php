<?php

namespace Tests\Feature;

use App\Http\Controllers\Api\TransactionController;
use App\Jobs\SendWhatsAppReceipt;
use App\Models\AiJob;
use App\Models\Customer;
use App\Models\DebtPayment;
use App\Models\Order;
use App\Models\Product;
use App\Models\Shift;
use App\Models\Tenant;
use App\Models\Transaction;
use App\Models\User;
use App\Services\WhatsAppService;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Issue #98: kasbon (utang pelanggan) dan cicilannya. */
class KasbonTest extends TestCase
{
    use RefreshDatabase;

    private const PHONE = '081200000001';

    private Tenant $tenant;
    private User $admin;
    private Product $product;
    private Shift $shift;

    protected function setUp(): void
    {
        parent::setUp();
        Queue::fake();
        [$this->tenant, $this->admin, $this->product, $this->shift] = $this->makeStore('Toko A');
        Sanctum::actingAs($this->admin);
    }

    private function makeStore(string $name, bool $tax = false, string $plan = 'free'): array
    {
        $tenant = Tenant::create([
            'name' => $name, 'slug' => str()->slug($name), 'tax_enabled' => $tax, 'void_pin' => Hash::make('123456'),
        ]);
        $admin   = User::factory()->create(['tenant_id' => $tenant->id, 'role' => 'admin', 'subscription_plan' => $plan]);
        $cat     = $tenant->categories()->create(['name' => 'Minuman', 'is_active' => true]);
        $product = $tenant->products()->create([
            'category_id' => $cat->id, 'name' => 'Es Teh', 'sku' => 'ET-1',
            'price' => 10000, 'cost' => 6000, 'stock' => 20, 'stock_alert' => 2, 'is_active' => true,
        ]);
        $shift = Shift::create([
            'tenant_id' => $tenant->id, 'user_id' => $admin->id, 'shift_number' => 1, 'shift_name' => 'Pagi',
            'status' => 'open', 'opened_at' => now(), 'opening_balance' => 50000,
        ]);

        return [$tenant, $admin, $product, $shift];
    }

    private function kasbon(array $extra = [], int $qty = 2)
    {
        return $this->postJson('/api/orders', array_merge([
            'items'          => [['product_id' => $this->product->id, 'quantity' => $qty]],
            'payment_method' => 'kasbon',
            'client_uuid'    => (string) Str::uuid(),
            'customer_phone' => self::PHONE,
        ], $extra));
    }

    private function debt(int $qty = 2): Order
    {
        return Order::find($this->kasbon(qty: $qty)->assertCreated()->json('data.id'));
    }

    private function pay(Order $order, mixed $amount, string $method = 'cash', ?string $key = null)
    {
        return $this->postJson("/api/debts/{$order->id}/payments", [
            'amount' => $amount, 'method' => $method, 'client_key' => $key ?? (string) Str::uuid(),
        ]);
    }

    private function void(Order $order)
    {
        return $this->postJson("/api/orders/{$order->id}/void", ['pin' => '123456', 'reason' => 'salah input']);
    }

    private function closeShift(int $counted = 50000)
    {
        return $this->postJson("/api/shifts/{$this->shift->id}/close", ['closing_balance' => $counted]);
    }

    private function userWith(string $role): User
    {
        return User::factory()->create(['tenant_id' => $this->tenant->id, 'role' => $role]);
    }

    public function test_kasbon_sale_reduces_stock_and_is_paid_with_the_kasbon_method_on_every_plan(): void
    {
        $this->kasbon()
            ->assertCreated()
            ->assertJsonPath('data.status', 'paid')
            ->assertJsonPath('data.transaction.payment_method', 'kasbon')
            ->assertJsonPath('data.kasbon', ['total' => 20000, 'paid' => 0, 'remaining' => 20000]);

        $this->assertSame(18, $this->product->fresh()->stock);
        $this->assertSame('settlement', Transaction::sole()->status);
        $this->assertNotNull(Order::sole()->customer_id);
    }

    public function test_phone_is_required_and_normalised(): void
    {
        $this->kasbon(['customer_phone' => null])->assertStatus(422);
        $this->kasbon(['customer_phone' => 'abc'])->assertStatus(422);
        $this->kasbon(['customer_phone' => '12'])->assertStatus(422);
        $this->assertSame(0, Order::count());
        $this->assertSame(20, $this->product->fresh()->stock);

        $this->debt();
        $this->kasbon(['customer_phone' => '+62 812-0000-0001'])->assertCreated();

        $this->getJson('/api/debts')->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.phone', '6281200000001')
            ->assertJsonPath('data.0.orders_count', 2)
            ->assertJsonPath('data.0.remaining', 40000);
    }

    public function test_resending_the_same_sale_records_it_once(): void
    {
        $uuid  = (string) Str::uuid();
        $first = $this->kasbon(['client_uuid' => $uuid])->assertCreated()->json('data.id');

        $this->kasbon(['client_uuid' => $uuid])->assertOk()->assertJsonPath('data.id', $first);

        $this->assertSame(1, Order::count());
        $this->assertSame(18, $this->product->fresh()->stock);

        $this->void(Order::sole())->assertOk();
        $this->kasbon(['client_uuid' => $uuid])->assertStatus(422);
    }

    public function test_a_client_uuid_from_another_store_is_rejected(): void
    {
        $uuid = (string) Str::uuid();
        $this->kasbon(['client_uuid' => $uuid])->assertCreated();

        [, $other, $product] = $this->makeStore('Toko B');
        Sanctum::actingAs($other);
        $this->product = $product;

        $this->kasbon(['client_uuid' => $uuid])->assertStatus(422)->assertJsonMissingPath('data');
    }

    public function test_discount_and_tax_are_part_of_the_debt(): void
    {
        $this->kasbon(['discount' => 5000])->assertCreated()->assertJsonPath('data.kasbon.remaining', 15000);

        $this->tenant->update(['tax_enabled' => true]);
        Sanctum::actingAs($this->admin->fresh());

        $this->kasbon(['discount' => 5000])->assertCreated()->assertJsonPath('data.kasbon.remaining', 16650);
    }

    public function test_zero_total_cannot_be_kasbon(): void
    {
        $this->kasbon(['discount' => 20000])->assertStatus(422);

        $this->assertSame(0, Order::count());
        $this->assertSame(20, $this->product->fresh()->stock);
    }

    public function test_kasbon_needs_an_open_shift(): void
    {
        $this->shift->update(['status' => 'closed']);

        $this->kasbon()->assertStatus(422)->assertJsonPath('no_shift', true);
    }

    public function test_offline_sync_refuses_kasbon(): void
    {
        $this->postJson('/api/sync/orders', ['orders' => [[
            'client_uuid' => (string) Str::uuid(), 'device_created_at' => now()->toIso8601String(),
            'payment_method' => 'kasbon', 'customer_phone' => self::PHONE,
            'items' => [['product_id' => $this->product->id, 'quantity' => 1]],
        ]]])->assertStatus(422);

        $this->assertSame(0, Order::count());
    }

    public function test_role_user_cannot_use_kasbon_at_all(): void
    {
        $order = $this->debt();
        Sanctum::actingAs($this->userWith('user'));

        $this->kasbon()->assertForbidden();
        $this->getJson('/api/debts')->assertForbidden();
        $this->getJson("/api/customers/{$order->customer_id}/debts")->assertForbidden();
        $this->pay($order, 1000)->assertForbidden();
        $this->assertSame(1, Order::count());
    }

    public function test_kasir_can_sell_on_kasbon_and_receive_instalments(): void
    {
        Sanctum::actingAs($this->userWith('kasir'));
        $order = $this->debt();

        $this->pay($order, 5000)->assertCreated();
        $this->getJson('/api/debts')->assertOk();
        $this->getJson("/api/customers/{$order->customer_id}/debts")->assertOk();
    }

    public function test_instalments_reduce_the_debt_until_it_is_paid_off(): void
    {
        $order = $this->debt();

        $this->pay($order, 5000)->assertCreated()->assertJsonPath('data.remaining', 15000);
        $this->getJson("/api/customers/{$order->customer_id}/debts")->assertOk()
            ->assertJsonPath('data.remaining', 15000)
            ->assertJsonPath('data.orders.0.paid', 5000)
            ->assertJsonPath('data.orders.0.payments.0.amount', 5000);
        $this->getJson("/api/orders/{$order->id}")->assertJsonPath('data.kasbon.remaining', 15000);
        $this->getJson('/api/transactions')->assertJsonPath('data.0.order.kasbon.remaining', 15000);
        $this->getJson("/api/customers/{$order->customer_id}")->assertJsonPath('data.orders.0.kasbon.remaining', 15000);

        $this->pay($order, 15001)->assertStatus(422);
        $this->pay($order, 15000, 'transfer')->assertCreated()->assertJsonPath('data.remaining', 0);
        $this->pay($order, 1)->assertStatus(422);

        $this->getJson('/api/debts')->assertJsonCount(0, 'data')->assertJsonPath('meta.total_remaining', 0);
        $this->assertSame(20000.0, (float) DebtPayment::sum('amount'));
    }

    public function test_amount_must_be_whole_rupiah_and_at_least_one(): void
    {
        $order = $this->debt();

        foreach ([0, -1, 1000.5, null] as $amount) {
            $this->pay($order, $amount)->assertStatus(422);
        }
        $this->pay($order, 1000, 'kasbon')->assertStatus(422);

        $this->assertSame(0, DebtPayment::count());
    }

    public function test_the_same_client_key_records_one_instalment(): void
    {
        $order = $this->debt();
        $key   = (string) Str::uuid();

        $this->pay($order, 20000, 'cash', $key)->assertCreated();
        // Kiriman ulang tetap sukses walau utangnya sudah lunas
        $this->pay($order, 20000, 'cash', $key)->assertOk()->assertJsonPath('data.remaining', 0);
        $this->pay($order, 5000, 'cash', $key)->assertStatus(422);

        $this->assertSame(1, DebtPayment::count());
    }

    public function test_the_same_client_key_may_be_used_by_another_store(): void
    {
        $key = (string) Str::uuid();
        $this->pay($this->debt(), 1000, 'cash', $key)->assertCreated();

        [, $other, $product] = $this->makeStore('Toko B');
        Sanctum::actingAs($other);
        $this->product = $product;

        $this->pay($this->debt(), 1000, 'cash', $key)->assertCreated();
    }

    public function test_only_kasbon_orders_accept_instalments(): void
    {
        $id = $this->postJson('/api/orders', ['items' => [['product_id' => $this->product->id, 'quantity' => 1]]])
            ->json('data.id');

        $this->pay(Order::find($id), 1000)->assertNotFound();
        $this->patchJson("/api/orders/{$id}/status", ['status' => 'paid'])->assertOk()->assertJsonPath('data.kasbon', null);
        $this->pay(Order::find($id), 1000)->assertNotFound();
        $this->postJson('/api/debts/999999/payments', [
            'amount' => 1, 'method' => 'cash', 'client_key' => (string) Str::uuid(),
        ])->assertNotFound();
    }

    public function test_cash_instalment_needs_an_open_shift_but_transfer_does_not(): void
    {
        $order = $this->debt();
        $this->closeShift()->assertOk();

        $this->pay($order, 1000)->assertStatus(422)->assertJsonPath('no_shift', true);
        $this->pay($order, 1000, 'qris')->assertCreated();
        $this->assertNull(DebtPayment::sole()->shift_id);
    }

    public function test_drawer_counts_cash_instalments_but_never_the_kasbon_sale(): void
    {
        $order = $this->debt();
        $this->pay($order, 5000)->assertCreated();
        $this->pay($order, 3000, 'transfer')->assertCreated();

        $this->getJson("/api/shifts/{$this->shift->id}/report")->assertOk()
            ->assertJsonPath('data.cash_summary.cash_sales', 0)
            ->assertJsonPath('data.cash_summary.debt_cash', 5000)
            ->assertJsonPath('data.cash_summary.expected_cash', 55000)
            ->assertJsonPath('data.payment_groups', ['cash' => 0, 'non_cash' => 0, 'kasbon' => 20000])
            ->assertJsonPath('data.payment_breakdown.0.method', 'kasbon')
            ->assertJsonPath('data.sales_summary.net_sales', 20000);

        $this->closeShift(55000)->assertOk()
            ->assertJsonPath('data.expected_balance', 55000)
            ->assertJsonPath('data.difference', 0);
    }

    public function test_reports_count_the_sale_once_and_instalments_are_not_revenue(): void
    {
        $order = $this->debt();
        $this->pay($order, 20000)->assertCreated();

        $this->getJson('/api/reports/sales')->assertOk()
            ->assertJsonPath('data.summary.total_revenue', 20000)
            ->assertJsonPath('data.summary.total_transactions', 1)
            ->assertJsonPath('data.summary.total_orders', 1)
            ->assertJsonPath('data.summary.total_cogs', 12000)
            ->assertJsonPath('data.payment_breakdown', [['method' => 'kasbon', 'count' => 1, 'total' => 20000]]);
    }

    public function test_void_removes_the_debt_without_touching_the_drawer(): void
    {
        $order = $this->debt();

        $this->void($order)->assertOk()->assertJsonPath('data.kasbon.remaining', 0);

        $this->assertSame(20, $this->product->fresh()->stock);
        $this->getJson('/api/debts')->assertJsonCount(0, 'data');
        $this->getJson("/api/customers/{$order->customer_id}/debts")->assertJsonCount(0, 'data.orders');
        $this->pay($order, 1000)->assertStatus(422);
        $this->closeShift()->assertOk()->assertJsonPath('data.expected_balance', 50000);
    }

    public function test_void_is_refused_once_an_instalment_exists(): void
    {
        $order = $this->debt();
        $this->pay($order, 1000, 'transfer')->assertCreated();

        $this->void($order)->assertStatus(422)
            ->assertJsonPath('message', 'Kasbon ini sudah ada cicilan, jadi tidak bisa di-void.');

        $this->assertSame('paid', $order->fresh()->status);
        $this->assertSame(18, $this->product->fresh()->stock);
    }

    public function test_other_payment_paths_cannot_add_a_second_payment(): void
    {
        $order = $this->debt();

        $this->postJson('/api/transactions/cash', ['order_id' => $order->id])->assertStatus(422);
        $this->patchJson("/api/orders/{$order->id}/status", ['status' => 'paid', 'payment_method' => 'cash'])->assertOk();
        $this->patchJson("/api/orders/{$order->id}/status", ['status' => 'cancelled'])->assertStatus(422);
        $this->patchJson('/api/transactions/' . Transaction::sole()->id . '/cancel')->assertStatus(422);

        $this->assertSame('kasbon', Transaction::sole()->payment_method);
        $this->assertSame('paid', $order->fresh()->status);
    }

    public function test_a_late_midtrans_notification_changes_nothing(): void
    {
        $order       = $this->debt();
        $transaction = Transaction::sole();

        foreach (['expire', 'settlement'] as $status) {
            app(TransactionController::class)->applyNotification($transaction, new class($transaction, $status) {
                public string $order_id;
                public string $transaction_id = 'mt-1';
                public string $payment_type = 'qris';
                public string $fraud_status = 'accept';

                public function __construct(Transaction $t, public string $transaction_status)
                {
                    $this->order_id = $t->midtrans_order_id;
                }

                public function getResponse(): array
                {
                    return [];
                }
            });
        }

        $this->assertSame('kasbon', $transaction->fresh()->payment_method);
        $this->assertSame('settlement', $transaction->fresh()->status);
        $this->assertSame('paid', $order->fresh()->status);
        $this->assertSame(18, $this->product->fresh()->stock);
        Queue::assertNotPushed(SendWhatsAppReceipt::class);
    }

    public function test_another_store_sees_and_pays_nothing(): void
    {
        $order = $this->debt();
        [, $other] = $this->makeStore('Toko B');
        Sanctum::actingAs($other);

        $this->getJson('/api/debts')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson("/api/customers/{$order->customer_id}/debts")->assertNotFound();
        $this->pay($order, 1000)->assertNotFound();
        $this->assertSame(0, DebtPayment::withoutGlobalScopes()->count());
    }

    public function test_a_developer_records_the_instalment_in_the_order_store_shift(): void
    {
        $order = $this->debt();
        // Shift toko lain yang lebih baru tidak boleh terpakai
        $this->makeStore('Toko B');
        $developer = User::factory()->create([
            'tenant_id' => null, 'role' => 'developer', 'email' => config('kasirai.developer_email'),
        ]);
        Sanctum::actingAs($developer);

        $this->getJson('/api/debts')->assertOk()->assertJsonCount(1, 'data');
        $this->pay($order, 1000)->assertCreated();

        $payment = DebtPayment::sole();
        $this->assertSame($this->tenant->id, (int) $payment->tenant_id);
        $this->assertSame($this->shift->id, (int) $payment->shift_id);
    }

    public function test_receipt_says_kasbon_with_the_remaining_amount(): void
    {
        $order = $this->debt();
        $this->pay($order, 5000)->assertCreated();

        $build = new \ReflectionMethod(WhatsAppService::class, 'buildReceiptMessage');
        $text  = $build->invoke(new WhatsAppService(), $order->fresh()->load(['items.product', 'transaction']));

        $this->assertStringContainsString('KASBON (Belum lunas)', $text);
        $this->assertStringContainsString('Rp 15.000', $text);
        $this->assertStringNotContainsString('(Lunas)', $text);
    }

    public function test_ai_prompt_includes_only_this_store_outstanding_debt(): void
    {
        [, $other, $product] = $this->makeStore('Toko B');
        $order = $this->debt();
        $this->pay($order, 5000)->assertCreated();

        Sanctum::actingAs($other);
        $this->product = $product;
        $this->debt(5);

        Sanctum::actingAs($this->admin);
        $this->postJson('/api/ai/query', ['query' => 'berapa piutang?'])->assertStatus(202);

        $this->assertStringContainsString('Rp 15.000', AiJob::sole()->prompt);
        $this->assertStringContainsString('piutang_kasbon_belum_dibayar', AiJob::sole()->prompt);
    }

    public function test_mobile_number_is_required_and_a_zero_after_62_is_dropped(): void
    {
        $this->kasbon(['customer_phone' => '0215550123'])->assertStatus(422);
        $this->assertSame(0, Order::count());

        $this->kasbon(['customer_phone' => '+62 0812-0000-0001'])->assertCreated();

        $this->assertSame('6281200000001', Customer::sole()->phone);
    }

    public function test_an_old_customer_stored_with_620_is_still_found(): void
    {
        $old = Customer::create(['tenant_id' => $this->tenant->id, 'phone' => '6208' . '1200000001']);

        foreach (['081200000001', '+62 0812 0000 0001', '6281200000001'] as $input) {
            $this->assertSame($old->id, Customer::findOrCreateByPhone($input, $this->tenant->id)->id);
        }

        $this->assertSame(1, Customer::count());
    }

    public function test_the_same_sale_key_with_different_content_is_rejected(): void
    {
        $uuid = (string) Str::uuid();
        $this->kasbon(['client_uuid' => $uuid, 'notes' => 'meja 1'])->assertCreated();

        $this->kasbon(['client_uuid' => $uuid, 'notes' => 'meja 1'], 3)->assertStatus(422)->assertJsonMissingPath('data');
        $this->kasbon(['client_uuid' => $uuid, 'notes' => 'meja 2'])->assertStatus(422);
        $this->kasbon(['client_uuid' => $uuid, 'notes' => 'meja 1', 'discount' => 1000])->assertStatus(422);
        $this->kasbon(['client_uuid' => $uuid, 'notes' => 'meja 1', 'customer_phone' => '081200000002'])->assertStatus(422);
        $this->kasbon(['client_uuid' => $uuid, 'notes' => 'meja 1'])->assertOk();

        $this->assertSame(1, Order::count());
        $this->assertSame(18, $this->product->fresh()->stock);
    }

    public function test_insufficient_stock_on_kasbon_is_a_422(): void
    {
        $this->kasbon(qty: 21)->assertStatus(422);

        $this->assertSame(0, Order::count());
    }

    public function test_customer_without_any_kasbon_has_no_debt_detail(): void
    {
        $customer = Customer::create(['tenant_id' => $this->tenant->id, 'phone' => '6281200000009']);

        $this->getJson("/api/customers/{$customer->id}/debts")->assertNotFound();
    }

    public function test_money_records_block_deleting_their_order_and_customer(): void
    {
        $order = $this->debt();
        $this->pay($order, 1000)->assertCreated();

        foreach ([fn () => $order->customer->delete(), fn () => $order->delete()] as $delete) {
            try {
                DB::transaction($delete);
                $this->fail('Catatan cicilan seharusnya menahan penghapusan.');
            } catch (QueryException) {
                $this->assertSame(1, DebtPayment::count());
            }
        }
    }

    public function test_deleting_a_store_or_a_cashier_keeps_the_instalments(): void
    {
        $kasir = $this->userWith('kasir');
        $order = $this->debt();
        Sanctum::actingAs($kasir);
        $this->pay($order, 1000)->assertCreated();

        Sanctum::actingAs($this->admin);
        $this->deleteJson("/api/users/{$kasir->id}")->assertOk();
        $this->assertNull(DebtPayment::sole()->user_id);

        Sanctum::actingAs(User::factory()->create([
            'tenant_id' => null, 'role' => 'developer', 'email' => config('kasirai.developer_email'),
        ]));
        $this->deleteJson("/api/dev/tenants/{$this->tenant->id}")->assertOk();
        $this->assertNull(DebtPayment::sole()->tenant_id);
    }

    public function test_ordinary_sales_and_closing_a_shift_work_without_the_debt_table(): void
    {
        // Di MySQL, DDL meng-commit transaksi tes dan tabelnya hilang untuk tes berikutnya
        if (DB::getDriverName() !== 'sqlite') {
            $this->markTestSkipped('Menghapus tabel hanya aman di SQLite.');
        }
        Schema::drop('debt_payments');

        $this->getJson('/api/sync/catalog')->assertOk()->assertJsonPath('data.kasbon_supported', false);

        $id = $this->postJson('/api/orders', ['items' => [['product_id' => $this->product->id, 'quantity' => 1]]])
            ->assertCreated()->json('data.id');
        $this->postJson('/api/transactions/cash', ['order_id' => $id])->assertOk();
        $this->getJson('/api/orders')->assertOk();
        $this->getJson("/api/orders/{$id}")->assertOk();
        $this->getJson('/api/transactions')->assertOk();
        $this->getJson("/api/shifts/{$this->shift->id}/report")->assertOk();
        $this->void(Order::find($id))->assertOk();
        $this->closeShift()->assertOk();
    }

    public function test_catalog_announces_kasbon_support(): void
    {
        $this->getJson('/api/sync/catalog')->assertOk()->assertJsonPath('data.kasbon_supported', true);
    }

    public function test_migration_is_safe_to_run_twice_and_keeps_old_payment_methods(): void
    {
        $this->debt();
        Transaction::query()->update(['payment_method' => 'cash']);
        $migration = require database_path('migrations/2027_01_02_000003_add_kasbon.php');

        $migration->up();
        $this->assertSame('cash', Transaction::sole()->payment_method);

        $migration->down();
        $this->assertSame('cash', Transaction::sole()->payment_method);
        $migration->up();
        $this->debt();
        $this->assertSame(2, Transaction::count());

        $this->expectException(\RuntimeException::class);
        $migration->down();
    }
}
