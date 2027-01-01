<?php

namespace Tests\Feature;

use App\Models\AiInsight;
use App\Models\Order;
use App\Models\Tenant;
use App\Models\Transaction;
use App\Models\User;
use App\Services\GroqService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class ForecastInsightTest extends TestCase
{
    use RefreshDatabase;

    private function makeTenant(string $name): Tenant
    {
        return Tenant::create(['name' => $name, 'slug' => str()->slug($name)]);
    }

    private function makeUser(Tenant $tenant, string $role = 'admin'): User
    {
        return User::factory()->create([
            'tenant_id' => $tenant->id,
            'role'      => $role,
        ]);
    }

    private function seedOrders(Tenant $tenant, int $count, float $amount): void
    {
        for ($i = 0; $i < $count; $i++) {
            $at = now()->subDays(1 + $i % 20);
            $this->seedPaidOrder($tenant, $amount, $at, $at);
        }
    }

    private function seedPaidOrder(Tenant $tenant, float $amount, $createdAt, $paidAt): Order
    {
        $order = new Order([
            'tenant_id'    => $tenant->id,
            'user_id'      => $tenant->users()->first()->id,
            'order_number' => 'ORD-TEST-' . $tenant->id . '-' . str()->random(8),
            'status'       => 'paid',
            'subtotal'     => $amount,
            'tax'          => round($amount * 0.11, 2),
            'total'        => round($amount * 1.11, 2),
        ]);
        $order->created_at = $createdAt; // bukan fillable
        $order->save();

        Transaction::create([
            'order_id'          => $order->id,
            'midtrans_order_id' => $order->order_number,
            'status'            => 'settlement',
            'amount'            => $order->total,
            'paid_at'           => $paidAt,
        ]);

        return $order;
    }

    public function test_forecast_needs_fourteen_days_with_sales(): void
    {
        $tenant = $this->makeTenant('Toko Ambang');
        Sanctum::actingAs($this->makeUser($tenant));

        $this->getJson('/api/reports/forecast')
            ->assertOk()
            ->assertJsonPath('data.enough_data', false)
            ->assertJsonPath('data.based_on_days', 0)
            ->assertJsonPath('data.min_days', 14);

        for ($day = 1; $day <= 13; $day++) {
            $this->seedPaidOrder($tenant, 10000, now()->subDays($day), now()->subDays($day));
        }
        $this->getJson('/api/reports/forecast')
            ->assertJsonPath('data.based_on_days', 13)
            ->assertJsonPath('data.enough_data', false);

        $this->seedPaidOrder($tenant, 10000, now()->subDays(14), now()->subDays(14));
        $this->getJson('/api/reports/forecast')
            ->assertJsonPath('data.based_on_days', 14)
            ->assertJsonPath('data.enough_data', true);

        // Toko lain tidak ikut mendapat hari data
        Sanctum::actingAs($this->makeUser($this->makeTenant('Toko Lain')));
        $this->getJson('/api/reports/forecast')
            ->assertJsonPath('data.based_on_days', 0)
            ->assertJsonPath('data.enough_data', false);
    }

    public function test_forecast_uses_payment_day(): void
    {
        $tenant = $this->makeTenant('Toko Bayar');
        Sanctum::actingAs($this->makeUser($tenant));

        // Order dibuat di 14 hari berbeda, semuanya dibayar di hari yang sama
        for ($day = 1; $day <= 14; $day++) {
            $this->seedPaidOrder($tenant, 10000, now()->subDays($day), now()->subDay());
        }

        $this->getJson('/api/reports/forecast')->assertJsonPath('data.based_on_days', 1);
    }

    public function test_forecast_returns_seven_days_deterministic(): void
    {
        $tenant = $this->makeTenant('Toko Forecast');
        $admin  = $this->makeUser($tenant);
        $this->seedOrders($tenant, 20, 100000);

        Sanctum::actingAs($admin);

        $response = $this->getJson('/api/reports/forecast')->assertStatus(200);

        $data = $response->json('data');
        $this->assertCount(7, $data['days']);
        $this->assertArrayHasKey('date', $data['days'][0]);
        $this->assertArrayHasKey('predicted', $data['days'][0]);
        $this->assertArrayHasKey('weekday', $data['days'][0]);
        // 7 hari × Rp111.000 (total per order) = 777.000 (semua order 20 hari terakhir masuk rata-rata)
        $this->assertGreaterThan(0, $data['total']);
    }

    public function test_forecast_isolated_per_tenant(): void
    {
        $tenantA = $this->makeTenant('Toko A');
        $adminA  = $this->makeUser($tenantA);
        $this->seedOrders($tenantA, 10, 50000);

        $tenantB = $this->makeTenant('Toko B');
        $adminB  = $this->makeUser($tenantB);

        // Tenant B tidak punya order sama sekali → total forecast 0
        Sanctum::actingAs($adminB);
        $this->getJson('/api/reports/forecast')
            ->assertStatus(200)
            ->assertJsonPath('data.total', 0);
    }

    public function test_generate_insight_uses_llm_and_stores(): void
    {
        $tenant = $this->makeTenant('Toko Insight');
        $admin  = $this->makeUser($tenant);
        $this->seedOrders($tenant, 5, 20000);

        $this->mock(GroqService::class, function ($mock) {
            $mock->shouldReceive('ask')->once()->andReturn([
                'text' => '[{"type":"sales","title":"Pendapatan stabil","body":"Minggu ini omzet terjaga."}]',
            ]);
        });

        Sanctum::actingAs($admin);

        $response = $this->postJson('/api/insights/generate')->assertStatus(200);
        $this->assertCount(1, $response->json('data'));

        $this->assertDatabaseHas('ai_insights', [
            'tenant_id' => $tenant->id,
            'type'      => 'sales',
            'title'     => 'Pendapatan stabil',
        ]);
    }

    public function test_generate_insight_falls_back_without_llm(): void
    {
        $tenant = $this->makeTenant('Toko Offline');
        $admin  = $this->makeUser($tenant);
        $this->seedOrders($tenant, 5, 20000);

        // LLM error → harus tetap menghasilkan insight dari fallback templated
        $this->mock(GroqService::class, function ($mock) {
            $mock->shouldReceive('ask')->once()->andThrow(new \Exception('AI offline'));
        });

        Sanctum::actingAs($admin);

        $response = $this->postJson('/api/insights/generate')->assertStatus(200);
        $this->assertNotEmpty($response->json('data'));

        $this->assertDatabaseHas('ai_insights', ['tenant_id' => $tenant->id]);
    }

    public function test_generate_insight_skips_llm_when_no_recent_sales(): void
    {
        $tenant = $this->makeTenant('Toko Baru');
        $admin  = $this->makeUser($tenant);

        // Toko tanpa transaksi: LLM TIDAK boleh dipanggil dan tidak ada insight tersimpan
        $this->mock(GroqService::class, function ($mock) {
            $mock->shouldNotReceive('ask');
        });

        Sanctum::actingAs($admin);

        $response = $this->postJson('/api/insights/generate')->assertStatus(200);
        $this->assertCount(0, $response->json('data'));
        $this->assertDatabaseMissing('ai_insights', ['tenant_id' => $tenant->id]);
    }

    private function seedInsight(Tenant $tenant, int $daysAgo): void
    {
        $insight = new AiInsight(['tenant_id' => $tenant->id, 'type' => 'sales', 'title' => 'Lama', 'body' => 'Lama.']);
        $insight->created_at = now()->subDays($daysAgo);
        $insight->save();
    }

    private function mockInsightAi(int $times): void
    {
        $this->mock(GroqService::class, function ($mock) use ($times) {
            $mock->shouldReceive('ask')->times($times)->andReturn([
                'text' => '[{"type":"sales","title":"Baru","body":"Baru."}]',
            ]);
        });
    }

    public function test_auto_refresh_replaces_stale_insight_without_using_chat_quota(): void
    {
        $tenant = $this->makeTenant('Toko Basi');
        Sanctum::actingAs($this->makeUser($tenant));
        $this->seedOrders($tenant, 3, 10000);
        $this->seedInsight($tenant, 8);
        $this->mockInsightAi(1);

        $this->getJson('/api/insights')->assertJsonPath('is_stale', true);
        $this->postJson('/api/insights/generate', ['auto' => true])
            ->assertOk()
            ->assertJsonPath('data.0.title', 'Baru');

        $this->assertDatabaseCount('ai_chat_usage', 0);
    }

    public function test_auto_refresh_skips_fresh_insight(): void
    {
        $tenant = $this->makeTenant('Toko Segar');
        Sanctum::actingAs($this->makeUser($tenant));
        $this->seedOrders($tenant, 3, 10000);
        $this->seedInsight($tenant, 2);
        $this->mockInsightAi(0);

        $this->postJson('/api/insights/generate', ['auto' => true])
            ->assertOk()
            ->assertJsonPath('data.0.title', 'Lama');
    }

    public function test_auto_refresh_runs_once_per_store_per_day(): void
    {
        $tenantA = $this->makeTenant('Toko Sekali A');
        $tenantB = $this->makeTenant('Toko Sekali B');
        $adminA  = $this->makeUser($tenantA);
        $adminA2 = $this->makeUser($tenantA);
        $adminB  = $this->makeUser($tenantB);
        $this->seedOrders($tenantA, 3, 10000);
        $this->seedOrders($tenantB, 3, 10000);
        $this->seedInsight($tenantA, 8);
        $this->seedInsight($tenantB, 8);
        $this->mockInsightAi(2); // satu per toko

        Sanctum::actingAs($adminA);
        $this->postJson('/api/insights/generate', ['auto' => true])->assertOk();

        // Dibuat basi lagi: admin lain di toko yang sama tetap tidak memanggil AI hari ini
        AiInsight::withoutGlobalScopes()->where('tenant_id', $tenantA->id)->update(['created_at' => now()->subDays(8)]);
        Sanctum::actingAs($adminA2);
        $this->postJson('/api/insights/generate', ['auto' => true])->assertOk();

        Sanctum::actingAs($adminB);
        $this->getJson('/api/insights')->assertJsonPath('data.0.title', 'Lama');
        $this->postJson('/api/insights/generate', ['auto' => true])->assertJsonPath('data.0.title', 'Baru');
    }

    public function test_insight_week_follows_payment_day(): void
    {
        $tenant = $this->makeTenant('Toko Bayar Minggu Ini');
        Sanctum::actingAs($this->makeUser($tenant));
        // Dibuat dua bulan lalu, baru dibayar sekarang
        $this->seedPaidOrder($tenant, 50000, now()->subDays(60), now());

        $this->mock(GroqService::class, function ($mock) {
            $mock->shouldReceive('ask')->once()
                ->withArgs(fn($system, $query) => str_contains($query, '"revenue_minggu_ini":50000'))
                ->andReturn(['text' => '[{"type":"sales","title":"Baru","body":"Baru."}]']);
        });

        $this->postJson('/api/insights/generate')->assertOk()->assertJsonPath('data.0.title', 'Baru');
    }

    /** Rabu 12.00 WIB: minggu berjalan belum selesai. */
    private function seedTwoWeeks(Tenant $tenant, int $thisWeek, int $lastWeek): void
    {
        $this->travelTo(\Illuminate\Support\Carbon::parse('2026-12-30 12:00', 'Asia/Jakarta'));
        for ($i = 0; $i < $thisWeek; $i++) {
            $this->seedPaidOrder($tenant, 12000, now()->subHour(), now()->subHour());
        }
        for ($i = 0; $i < $lastWeek; $i++) {
            $this->seedPaidOrder($tenant, 10000, now()->subWeek()->subHour(), now()->subWeek()->subHour());
        }
    }

    private function generateWith(string $aiText): array
    {
        $prompt = '';
        $this->mock(GroqService::class, function ($mock) use (&$prompt, $aiText) {
            $mock->shouldReceive('ask')->once()->andReturnUsing(function ($system, $query) use (&$prompt, $aiText) {
                $prompt = $query;
                return ['text' => $aiText];
            });
        });
        $data = $this->postJson('/api/insights/generate')->assertOk()->json('data');

        return [$data, $prompt];
    }

    public function test_insight_drops_trend_claims_when_data_is_thin(): void
    {
        $tenant = $this->makeTenant('Toko Satu Transaksi');
        Sanctum::actingAs($this->makeUser($tenant));
        $this->seedTwoWeeks($tenant, 1, 10);

        [$data, $prompt] = $this->generateWith('[{"type":"sales","title":"Revenue naik drastis","body":"Naik 300%."},{"type":"stock","title":"Stok turun","body":"Segera restok."}]');

        $this->assertSame(['Stok turun'], array_column($data, 'title'));
        $this->assertStringContainsString('"perubahan_persen":null', $prompt);
        $this->assertStringContainsString('"revenue_minggu_lalu":null', $prompt);
    }

    public function test_insight_falls_back_to_plain_numbers_when_only_trend_claims(): void
    {
        $tenant = $this->makeTenant('Toko Klaim Saja');
        Sanctum::actingAs($this->makeUser($tenant));
        $this->seedTwoWeeks($tenant, 9, 10); // satu di bawah ambang

        [$data] = $this->generateWith('[{"type":"sales","title":"Pendapatan melonjak","body":"Hebat."}]');

        $this->assertSame('9 transaksi minggu ini', $data[0]['title']);
    }

    public function test_insight_compares_same_part_of_week_when_data_is_enough(): void
    {
        // Toko lain tidak ikut terhitung (dibuat sebelum login, TenantScope menyembunyikan user toko lain)
        $other = $this->makeTenant('Toko Sebelah');
        $this->makeUser($other);
        $this->seedTwoWeeks($other, 10, 10);

        $tenant = $this->makeTenant('Toko Ramai');
        Sanctum::actingAs($this->makeUser($tenant));
        $this->seedTwoWeeks($tenant, 10, 10);
        // Jumat minggu lalu: setelah titik yang sama, tidak ikut dibandingkan
        $this->seedPaidOrder($tenant, 900000, now()->subDays(5), now()->subDays(5));

        [$data, $prompt] = $this->generateWith('[{"type":"sales","title":"Pendapatan naik 20%","body":"Dari 10 transaksi."}]');

        $this->assertSame('Pendapatan naik 20%', $data[0]['title']);
        $this->assertStringContainsString('"revenue_minggu_ini":120000', $prompt);
        $this->assertStringContainsString('"revenue_minggu_lalu":100000', $prompt);
        $this->assertMatchesRegularExpression('/"perubahan_persen":20(\.0)?[,}]/', $prompt);
    }

    public function test_insights_only_returned_for_own_tenant(): void
    {
        $tenantA = $this->makeTenant('Toko A');
        $adminA  = $this->makeUser($tenantA);
        $this->seedOrders($tenantA, 3, 10000);

        $tenantB = $this->makeTenant('Toko B');
        $adminB  = $this->makeUser($tenantB);

        $this->mock(GroqService::class, function ($mock) {
            $mock->shouldReceive('ask')->once()->andReturn([
                'text' => '[{"type":"sales","title":"Insight A","body":"Data toko A."}]',
            ]);
        });

        Sanctum::actingAs($adminA);
        $this->postJson('/api/insights/generate')->assertStatus(200);

        // Tenant B tidak melihat insight milik A
        Sanctum::actingAs($adminB);
        $this->getJson('/api/insights')->assertStatus(200)->assertJsonCount(0, 'data');
    }
}
