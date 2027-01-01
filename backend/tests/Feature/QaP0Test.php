<?php

namespace Tests\Feature;

use App\Models\Order;
use App\Models\Product;
use App\Models\Shift;
use App\Models\Tenant;
use App\Models\Transaction;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Temuan QA prioritas P0: laba tanpa PPN (#71), jam WIB (#72),
 * kelola user oleh admin (#73), dan PPN per toko (#93).
 * RefreshDatabase mengosongkan data sebelum setiap skenario.
 */
class QaP0Test extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;
    private User $admin;
    private Product $product;

    protected function setUp(): void
    {
        parent::setUp();
        [$this->tenant, $this->admin, $this->product] = $this->makeStore('Toko A');
        Sanctum::actingAs($this->admin);
    }

    private function makeStore(string $name): array
    {
        $tenant  = Tenant::create(['name' => $name, 'slug' => str()->slug($name)]);
        $admin   = User::factory()->create(['tenant_id' => $tenant->id, 'role' => 'admin']);
        $cat     = $tenant->categories()->create(['name' => 'Minuman', 'is_active' => true]);
        $product = $tenant->products()->create([
            'category_id' => $cat->id, 'name' => 'Es Teh', 'sku' => 'ET-1',
            'price' => 4000, 'cost' => 2500, 'stock' => 10, 'stock_alert' => 2, 'is_active' => true,
        ]);
        Shift::create([
            'tenant_id' => $tenant->id, 'user_id' => $admin->id, 'shift_number' => 1, 'shift_name' => 'Pagi',
            'status' => 'open', 'opened_at' => now(), 'opening_balance' => 0,
        ]);

        return [$tenant, $admin, $product];
    }

    private function sell(int $qty = 1): Order
    {
        $id = $this->postJson('/api/orders', ['items' => [['product_id' => $this->product->id, 'quantity' => $qty]]])
            ->assertCreated()->json('data.id');
        $this->patchJson("/api/orders/{$id}/status", ['status' => 'paid', 'payment_method' => 'cash'])->assertOk();

        return Order::find($id);
    }

    private function summary(string $from, ?string $to = null): array
    {
        return $this->getJson("/api/reports/sales?date_from={$from}&date_to=" . ($to ?? $from))
            ->assertOk()->json('data.summary');
    }

    // ── #71 laba ──

    public function test_profit_excludes_tax(): void
    {
        $this->sell();
        $s = $this->summary(\App\Support\BusinessTime::today());

        $this->assertEquals(4000, $s['total_revenue']);
        $this->assertEquals(440, $s['total_tax']);
        $this->assertEquals(4440, $s['total_received']);
        $this->assertEquals(1500, $s['gross_profit']);
        $this->assertEquals(37.5, $s['profit_margin']);
    }

    public function test_ai_insight_revenue_excludes_tax(): void
    {
        $this->sell();
        $prompt = '';
        $this->mock(\App\Services\GroqService::class, function ($mock) use (&$prompt) {
            $mock->shouldReceive('ask')->once()->andReturnUsing(function (...$args) use (&$prompt) {
                $prompt = json_encode($args);
                return ['text' => '[]'];
            });
        });
        $this->postJson('/api/insights/generate')->assertOk();

        $this->assertStringContainsString('4000', $prompt);
        $this->assertStringNotContainsString('4440', $prompt);
    }

    public function test_voided_order_is_not_counted(): void
    {
        $order = $this->sell();
        $this->tenant->update(['void_pin' => bcrypt('123456')]);
        $this->postJson("/api/orders/{$order->id}/void", ['pin' => '123456', 'reason' => 'Salah input'])->assertOk();
        $s = $this->summary(\App\Support\BusinessTime::today());

        $this->assertEquals(0, $s['total_revenue']);
        $this->assertEquals(0, $s['gross_profit']);
        $this->assertSame(10, $this->product->fresh()->stock);
    }

    public function test_cashier_is_not_counted_as_customer(): void
    {
        $this->sell();
        $res = $this->getJson('/api/reports/sales')->assertOk();

        $this->assertEquals(0, $res->json('data.summary.total_customers'));
        $this->assertSame('Pelanggan umum', $res->json('data.recent_transactions.0.customer'));
    }

    public function test_stock_value_uses_cost(): void
    {
        $this->assertEquals(25000, $this->getJson('/api/reports/stock')->assertOk()->json('data.summary.total_stock_value'));
    }

    // ── #72 jam WIB ──

    public function test_sale_after_midnight_wib_belongs_to_that_day(): void
    {
        // 02.30 WIB tanggal 5 = 19.30 UTC tanggal 4
        Carbon::setTestNow(Carbon::parse('2026-12-05 02:30', 'Asia/Jakarta')->utc());
        $order = $this->sell();

        $this->assertEquals(4000, $this->summary('2026-12-05')['total_revenue']);
        $this->assertEquals(0, $this->summary('2026-12-04')['total_revenue']);

        $chart = $this->getJson('/api/reports/sales?date_from=2026-12-05&date_to=2026-12-05')->json('data.chart_data');
        $this->assertCount(1, $chart);
        $this->assertEquals(4000, $chart[0]['total_revenue']);

        $this->getJson("/api/orders/{$order->id}")->assertJsonPath('data.created_at', '05 Dec 2026 02:30');
        $this->getJson('/api/orders?date_from=2026-12-05&date_to=2026-12-05')->assertJsonCount(1, 'data');
        $this->getJson('/api/orders?date_from=2026-12-04&date_to=2026-12-04')->assertJsonCount(0, 'data');
    }

    /** Frontend mem-parse field ini: "Des" akan membuat halaman error. */
    public function test_tanggal_yang_diparse_frontend_tetap_bahasa_inggris(): void
    {
        $this->travelTo(Carbon::parse('2026-12-05 10:00', 'Asia/Jakarta')->utc());
        $this->admin->forceFill(['created_at' => now()])->save();
        $order = $this->sell();
        $waktu = '05 Dec 2026 10:00';

        $this->getJson("/api/orders/{$order->id}")
            ->assertJsonPath('data.created_at', $waktu)
            ->assertJsonPath('data.transaction.paid_at', $waktu);
        $this->getJson('/api/transactions')
            ->assertJsonPath('data.0.paid_at', $waktu)
            ->assertJsonPath('data.0.created_at', $waktu);
        $this->getJson('/api/users')->assertJsonPath('data.0.created_at', '05 Dec 2026');
    }

    // ── #93 PPN per toko ──

    public function test_admin_can_turn_tax_off(): void
    {
        $this->getJson('/api/me')->assertJsonFragment(['tax_enabled' => true, 'tax_rate' => 0.11]);
        $this->putJson('/api/profile', ['tax_enabled' => false])->assertOk();
        $this->admin->unsetRelation('tenant');

        $order = $this->sell();
        $this->assertEquals(0, $order->tax);
        $this->assertEquals(4000, $order->total);
        $this->assertEquals(0, $this->getJson('/api/sync/catalog')->json('data.tax_rate'));
    }

    public function test_cashier_cannot_change_tax(): void
    {
        Sanctum::actingAs(User::factory()->create(['tenant_id' => $this->tenant->id, 'role' => 'kasir']));
        $this->putJson('/api/profile', ['tax_enabled' => false]);

        $this->assertTrue($this->tenant->fresh()->tax_enabled);
    }

    public function test_offline_order_keeps_rate_the_customer_paid(): void
    {
        $this->tenant->update(['tax_enabled' => false]);
        $base = [
            'device_created_at' => now()->toIso8601String(), 'payment_method' => 'cash',
            'items' => [['product_id' => $this->product->id, 'quantity' => 1, 'price_seen' => 4000]],
        ];
        $this->postJson('/api/sync/orders', ['orders' => [
            $base + ['client_uuid' => (string) str()->uuid(), 'tax_rate' => 0.11],
        ]])->assertOk()->assertJsonPath('data.results.0.flags.0.type', 'tax_changed');
        $this->assertEquals(4440, Order::first()->total);

        $this->postJson('/api/sync/orders', ['orders' => [
            $base + ['client_uuid' => (string) str()->uuid(), 'tax_rate' => 0.5],
        ]])->assertStatus(422);
    }

    public function test_old_app_offline_order_without_rate_keeps_eleven_percent(): void
    {
        $this->tenant->update(['tax_enabled' => false]);
        $this->postJson('/api/sync/orders', ['orders' => [[
            'client_uuid' => (string) str()->uuid(), 'device_created_at' => now()->toIso8601String(), 'payment_method' => 'cash',
            'items' => [['product_id' => $this->product->id, 'quantity' => 1, 'price_seen' => 4000]],
        ]]])->assertOk();

        $this->assertEquals(4440, Order::first()->total);
    }

    public function test_order_paid_after_midnight_keeps_profit_on_payment_day(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-04 23:50', 'Asia/Jakarta')->utc());
        $id = $this->postJson('/api/orders', ['items' => [['product_id' => $this->product->id, 'quantity' => 1]]])->json('data.id');
        $this->assertStringStartsWith('ORD-20261204-', Order::find($id)->order_number);
        Carbon::setTestNow(Carbon::parse('2026-12-05 00:10', 'Asia/Jakarta')->utc());
        $this->patchJson("/api/orders/{$id}/status", ['status' => 'paid'])->assertOk();

        $this->assertEquals(0, $this->summary('2026-12-04')['gross_profit']);
        $paid = $this->summary('2026-12-05');
        $this->assertEquals(1500, $paid['gross_profit']);
        $this->assertEquals(1, $paid['total_orders']);
    }

    public function test_invalid_date_filter_is_rejected(): void
    {
        $this->getJson('/api/orders?date_from=abc')->assertStatus(422);
        $this->getJson('/api/transactions?date_to=2026-13-40')->assertStatus(422);
        $this->getJson('/api/reports/sales?date_from=abc')->assertStatus(422);
    }

    public function test_stock_pdf_shows_cost_value(): void
    {
        $html = view('reports.stock', ['products' => Product::with('category')->get(), 'generated_at' => '-'])->render();
        $this->assertStringContainsString('Rp 25.000', $html);
    }

    // ── #88 info teknis AI ──

    public function test_ai_job_hides_provider_from_store_owner(): void
    {
        $job = \App\Models\AiJob::create([
            'user_id' => $this->admin->id, 'type' => 'sales_analysis', 'status' => 'completed', 'query' => 'q', 'prompt' => 'p',
            'response' => 'jawaban', 'provider' => 'groq', 'model' => 'm', 'tokens_used' => 9,
        ]);
        $data = $this->getJson("/api/ai/jobs/{$job->id}")->assertOk()->json('data.data');

        $this->assertSame(['response' => 'jawaban'], $data);
    }

    // ── #73 kelola user ──

    public function test_cashier_with_sales_cannot_be_deleted(): void
    {
        $kasir = User::factory()->create(['tenant_id' => $this->tenant->id, 'role' => 'kasir']);
        Sanctum::actingAs($kasir);
        $this->sell();

        Sanctum::actingAs($this->admin);
        $this->deleteJson("/api/users/{$kasir->id}")->assertStatus(422);
        $this->assertDatabaseCount('orders', 1);
        $this->assertDatabaseCount('transactions', 1);
    }

    public function test_deactivating_cashier_revokes_tokens(): void
    {
        $kasir = User::factory()->create(['tenant_id' => $this->tenant->id, 'role' => 'kasir']);
        $kasir->createToken('hp');
        $this->patchJson("/api/users/{$kasir->id}/toggle")->assertOk();
        $this->assertSame(0, $kasir->tokens()->count());
    }

    public function test_similar_category_name_is_rejected(): void
    {
        $this->postJson('/api/categories', ['name' => 'Minuman!'])->assertStatus(422);
    }


    public function test_admin_manages_only_own_cashiers(): void
    {
        [$other, $otherAdmin] = $this->makeStore('Toko B');
        $otherKasir = User::factory()->create(['tenant_id' => $other->id, 'role' => 'kasir']);

        // tenant_id kiriman diabaikan
        $id = $this->postJson('/api/users', [
            'name' => 'Kasir Baru', 'email' => 'kasir@example.com', 'password' => 'Rahasia123!',
            'password_confirmation' => 'Rahasia123!', 'role' => 'kasir', 'tenant_id' => $other->id,
        ])->assertCreated()->json('data.id');
        $this->assertEquals($this->tenant->id, User::find($id)->tenant_id);

        $emails = collect($this->getJson('/api/users')->assertOk()->json('data'))->pluck('email');
        $this->assertContains('kasir@example.com', $emails);
        $this->assertNotContains($otherKasir->email, $emails);

        foreach ([$otherKasir, $otherAdmin] as $target) {
            $this->assertContains($this->getJson("/api/users/{$target->id}")->status(), [403, 404]);
            $this->assertContains($this->putJson("/api/users/{$target->id}", ['name' => 'X'])->status(), [403, 404]);
            $this->assertContains($this->patchJson("/api/users/{$target->id}/toggle")->status(), [403, 404]);
            $this->assertContains($this->deleteJson("/api/users/{$target->id}")->status(), [403, 404]);
        }
        $this->assertNotNull($otherKasir->fresh());

        $this->patchJson("/api/users/{$id}/toggle")->assertOk();
        $this->deleteJson("/api/users/{$id}")->assertOk();
    }

    public function test_admin_cannot_raise_roles_or_touch_other_admin(): void
    {
        $kasir  = User::factory()->create(['tenant_id' => $this->tenant->id, 'role' => 'kasir']);
        $admin2 = User::factory()->create(['tenant_id' => $this->tenant->id, 'role' => 'admin']);

        foreach (['admin', 'developer'] as $role) {
            $this->assertContains($this->patchJson("/api/users/{$kasir->id}/role", ['role' => $role])->status(), [403, 422]);
            $this->assertContains($this->putJson("/api/users/{$kasir->id}", ['role' => $role])->status(), [403, 422]);
        }
        $this->putJson("/api/users/{$admin2->id}", ['name' => 'X'])->assertForbidden();
        $this->deleteJson("/api/users/{$admin2->id}")->assertForbidden();
        $this->assertSame('kasir', $kasir->fresh()->role);
    }

    // ── Isolasi katalog antar toko ──

    public function test_two_stores_can_use_same_category_name_and_sku(): void
    {
        $other = Tenant::create(['name' => 'Toko B', 'slug' => 'toko-b']);
        Sanctum::actingAs(User::factory()->create(['tenant_id' => $other->id, 'role' => 'admin']));
        $product = ['name' => 'Es Teh', 'sku' => 'ET-1', 'price' => 1000, 'stock' => 1];

        // Kategori milik Toko A ditolak
        $this->postJson('/api/products', $product + ['category_id' => $this->product->category_id])->assertStatus(422);

        $cat = $this->postJson('/api/categories', ['name' => 'Minuman'])->assertCreated()->json('data.id');
        $this->postJson('/api/products', $product + ['category_id' => $cat])->assertCreated();
        $this->postJson('/api/products', $product + ['category_id' => $cat])->assertStatus(422);
    }

    public function test_cashier_cannot_open_user_management(): void
    {
        Sanctum::actingAs(User::factory()->create(['tenant_id' => $this->tenant->id, 'role' => 'kasir']));
        $this->getJson('/api/users')->assertForbidden();
    }
}
