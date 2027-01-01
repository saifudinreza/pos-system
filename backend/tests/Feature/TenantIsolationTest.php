<?php

namespace Tests\Feature;

use App\Models\AiChatUsage;
use App\Models\AiQueryLog;
use App\Models\Category;
use App\Models\Order;
use App\Models\Product;
use App\Models\Tenant;
use App\Models\Transaction;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class TenantIsolationTest extends TestCase
{
    use RefreshDatabase;

    private function makeTenant(string $name): Tenant
    {
        return Tenant::create(['name' => $name, 'slug' => str()->slug($name)]);
    }

    private function makeAdmin(Tenant $tenant): User
    {
        return User::factory()->create([
            'tenant_id' => $tenant->id,
            'role'      => 'admin',
        ]);
    }

    private function makePaidOrder(Tenant $tenant, User $user, float $amount): Order
    {
        $order = Order::create([
            'tenant_id'    => $tenant->id,
            'user_id'      => $user->id,
            'order_number' => 'ORD-' . strtoupper(str()->random(10)),
            'status'       => 'paid',
            'subtotal'     => $amount,
            'tax'          => 0,
            'total'        => $amount,
        ]);

        Transaction::create([
            'order_id'          => $order->id,
            'midtrans_order_id' => 'MID-' . strtoupper(str()->random(10)),
            'status'            => 'settlement',
            'payment_method'    => 'cash',
            'amount'            => $amount,
            'paid_at'           => now(),
        ]);

        return $order;
    }

    // ── AI QUERY, data penjualan tidak boleh bocor antar tenant ──

    public function test_ai_query_does_not_leak_revenue_from_other_tenant(): void
    {
        $tenantA = $this->makeTenant('Toko A');
        $tenantB = $this->makeTenant('Toko B');
        $adminA  = $this->makeAdmin($tenantA);
        $adminB  = $this->makeAdmin($tenantB);

        $this->makePaidOrder($tenantA, $adminA, 50000);
        $this->makePaidOrder($tenantB, $adminB, 999000);

        // Mock AI provider, tangkap isi prompt yang dikirim ke LLM
        $capturedPrompt = null;
        $this->mock(\App\Services\GroqService::class, function ($mock) use (&$capturedPrompt) {
            $mock->shouldReceive('buildSalesPrompt')->andReturnUsing(function ($data) use (&$capturedPrompt) {
                $capturedPrompt = json_encode($data);
                return 'system';
            });
            $mock->shouldReceive('ask')->andReturn([
                'text'       => 'analisis selesai',
                'tokens_used' => 10,
                'provider'   => 'test',
                'model'      => 'test-model',
            ]);
        });

        Sanctum::actingAs($adminA);

        $response = $this->postJson('/api/ai/query', ['query' => 'berapa pendapatan bulan ini?']);

        $response->assertStatus(202);
        $this->assertNotNull($capturedPrompt, 'AI prompt tidak pernah dikirim');
        $this->assertStringContainsString('50.000', $capturedPrompt, 'Data tenant A harus ada di prompt');
        $this->assertStringNotContainsString('999.000', $capturedPrompt, 'Data tenant B bocor ke prompt tenant A!');

        // Job diproses sync dalam test → hasilnya sudah 'completed'
        $jobId = $response->json('job_id');
        $this->getJson("/api/ai/jobs/{$jobId}")
            ->assertOk()
            ->assertJsonPath('data.status', 'completed')
            ->assertJsonPath('data.data.response', 'analisis selesai');
    }

    // ── AI LOGS, admin tenant hanya lihat log user tenant sendiri ──

    public function test_ai_logs_only_for_developer(): void
    {
        $tenantA = $this->makeTenant('Toko A');
        $tenantB = $this->makeTenant('Toko B');
        $adminA  = $this->makeAdmin($tenantA);
        $userB   = User::factory()->create(['tenant_id' => $tenantB->id, 'role' => 'admin']);

        AiQueryLog::create([
            'user_id'     => $adminA->id,
            'type'        => 'sales_analysis',
            'query'       => 'pertanyaan toko A',
            'response'    => 'jawaban',
            'tokens_used' => 5,
        ]);
        AiQueryLog::create([
            'user_id'     => $userB->id,
            'type'        => 'sales_analysis',
            'query'       => 'pertanyaan toko B',
            'response'    => 'jawaban',
            'tokens_used' => 5,
        ]);

        // Log AI tidak lagi terbuka untuk admin toko, hanya developer
        Sanctum::actingAs($adminA);
        $this->getJson('/api/ai/logs')->assertForbidden();

        Sanctum::actingAs(User::factory()->create(['tenant_id' => null, 'role' => 'developer', 'email' => User::developerEmail()]));
        $this->getJson('/api/ai/logs')->assertOk()->assertJsonCount(2, 'data');
    }

    // ── AI STATS, summary hanya hitung user dalam tenant sendiri ──

    public function test_ai_stats_only_for_developer(): void
    {
        $tenantA = $this->makeTenant('Toko A');
        $tenantB = $this->makeTenant('Toko B');
        $adminA  = $this->makeAdmin($tenantA);
        $adminB  = $this->makeAdmin($tenantB);

        AiQueryLog::create(['user_id' => $adminA->id, 'type' => 'sales_analysis', 'query' => 'q', 'response' => 'r', 'tokens_used' => 5]);
        AiQueryLog::create(['user_id' => $adminA->id, 'type' => 'stock_prediction', 'query' => 'q', 'response' => 'r', 'tokens_used' => 5]);
        AiQueryLog::create(['user_id' => $adminB->id, 'type' => 'sales_analysis', 'query' => 'q', 'response' => 'r', 'tokens_used' => 5]);

        Sanctum::actingAs($adminA);
        $this->getJson('/api/ai/stats')->assertForbidden();

        Sanctum::actingAs(User::factory()->create(['tenant_id' => null, 'role' => 'developer', 'email' => User::developerEmail()]));
        $this->getJson('/api/ai/stats')->assertOk()->assertJsonPath('summary.today.requests', 3);
    }

    // ── REPORT SALES, transaksi tenant lain tidak masuk summary ──

    public function test_report_sales_only_include_own_tenant_transactions(): void
    {
        $tenantA = $this->makeTenant('Toko A');
        $tenantB = $this->makeTenant('Toko B');
        $adminA  = $this->makeAdmin($tenantA);
        $adminB  = $this->makeAdmin($tenantB);

        $this->makePaidOrder($tenantA, $adminA, 50000);
        $this->makePaidOrder($tenantB, $adminB, 999000);

        Sanctum::actingAs($adminA);

        $response = $this->getJson('/api/reports/sales?period=daily');

        $response->assertOk();
        $this->assertEquals(50000, (int) $response->json('data.summary.total_revenue'));
        $this->assertEquals(1, (int) $response->json('data.summary.total_transactions'));
    }

    // ── DEVELOPER TENANT FILTER, produk & kategori bisa difilter per tenant ──

    private function makeProduct(Tenant $tenant, Category $category, string $name, string $sku): Product
    {
        return Product::create([
            'tenant_id'   => $tenant->id,
            'category_id' => $category->id,
            'name'        => $name,
            'sku'         => $sku,
            'price'       => 1000,
            'stock'       => 5,
            'is_active'   => true,
        ]);
    }

    public function test_developer_can_filter_products_and_categories_by_tenant(): void
    {
        $tenantA = $this->makeTenant('Toko A');
        $tenantB = $this->makeTenant('Toko B');
        $dev = User::factory()->create(['tenant_id' => null, 'role' => 'developer', 'email' => User::developerEmail()]);

        $catA = Category::create(['tenant_id' => $tenantA->id, 'name' => 'Kat A', 'slug' => 'kat-a']);
        $catB = Category::create(['tenant_id' => $tenantB->id, 'name' => 'Kat B', 'slug' => 'kat-b']);
        $this->makeProduct($tenantA, $catA, 'Produk A', 'A1');
        $this->makeProduct($tenantB, $catB, 'Produk B', 'B1');

        Sanctum::actingAs($dev);

        // Tanpa filter → semua data lintas tenant
        $this->getJson('/api/products')->assertOk()->assertJsonCount(2, 'data');
        $this->getJson('/api/categories')->assertOk()->assertJsonCount(2, 'data');

        // Filter tenant A → hanya data tenant A
        $prod = $this->getJson('/api/products?tenant_id=' . $tenantA->id);
        $prod->assertOk()->assertJsonCount(1, 'data');
        $prod->assertJsonPath('data.0.name', 'Produk A');

        $cat = $this->getJson('/api/categories?tenant_id=' . $tenantA->id);
        $cat->assertOk()->assertJsonCount(1, 'data');
        $cat->assertJsonPath('data.0.name', 'Kat A');
    }

    public function test_non_developer_cannot_cross_tenant_via_filter(): void
    {
        $tenantA = $this->makeTenant('Toko A');
        $tenantB = $this->makeTenant('Toko B');
        $adminA  = $this->makeAdmin($tenantA);

        $catA = Category::create(['tenant_id' => $tenantA->id, 'name' => 'Kat A', 'slug' => 'kat-a']);
        $catB = Category::create(['tenant_id' => $tenantB->id, 'name' => 'Kat B', 'slug' => 'kat-b']);
        $this->makeProduct($tenantA, $catA, 'Produk A', 'A1');
        $this->makeProduct($tenantB, $catB, 'Produk B', 'B1');

        Sanctum::actingAs($adminA);

        // Param tenant_id milik tenant lain DIABAIKAN → hanya tenant sendiri
        $prod = $this->getJson('/api/products?tenant_id=' . $tenantB->id);
        $prod->assertOk()->assertJsonCount(1, 'data');
        $prod->assertJsonPath('data.0.name', 'Produk A');
    }
}
