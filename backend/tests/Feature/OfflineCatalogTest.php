<?php

namespace Tests\Feature;

use App\Models\Order;
use App\Models\Product;
use App\Models\Shift;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * GET /api/sync/catalog (bekal kasir offline) + field source/sync_flags di daftar order.
 */
class OfflineCatalogTest extends TestCase
{
    use RefreshDatabase;

    private function toko(string $name): Tenant
    {
        return Tenant::create(['name' => $name, 'slug' => Str::slug($name), 'is_active' => true]);
    }

    private function member(Tenant $tenant, string $role = 'kasir'): User
    {
        return User::factory()->create(['tenant_id' => $tenant->id, 'role' => $role]);
    }

    private function produk(Tenant $tenant, array $attrs = []): Product
    {
        $category = $tenant->categories()->firstOrCreate(['name' => 'Umum ' . $tenant->name], ['is_active' => true]);

        return $tenant->products()->create(array_merge([
            'category_id' => $category->id,
            'name'        => 'Produk ' . Str::random(5),
            'sku'         => 'SKU-' . strtoupper(Str::random(6)),
            'price'       => 5000,
            'cost'        => 3000,
            'stock'       => 10,
            'stock_alert' => 2,
            'is_active'   => true,
        ], $attrs));
    }

    public function test_katalog_penuh_hanya_produk_aktif_toko_sendiri(): void
    {
        $tokoA = $this->toko('Warung A');
        $tokoB = $this->toko('Warung B');
        $aktif = $this->produk($tokoA, ['price' => 12500]);
        $this->produk($tokoA, ['is_active' => false]);
        $this->produk($tokoB);
        $tokoA->update(['qris_image' => 'qris/a.png']);

        $kasir = $this->member($tokoA);
        Shift::create([
            'tenant_id' => $tokoA->id, 'user_id' => $kasir->id, 'shift_number' => 2,
            'shift_name' => 'Sore', 'status' => 'open', 'opened_at' => now(),
            'start_time' => '14:00:00', 'end_time' => '22:00:00', 'opening_balance' => 0,
        ]);
        Sanctum::actingAs($kasir);

        $res = $this->getJson('/api/sync/catalog')->assertOk()
            ->assertJsonPath('data.full', true)
            ->assertJsonCount(1, 'data.products')
            ->assertJsonPath('data.products.0.id', $aktif->id)
            ->assertJsonPath('data.products.0.price', 12500)
            ->assertJsonPath('data.product_ids', [$aktif->id])
            ->assertJsonPath('data.shift.shift_name', 'Sore')
            ->assertJsonPath('data.shift.end_time', '22:00')
            ->assertJsonPath('data.tenant.qris_image_url', url('/api/media/qris/a.png'))
            ->assertJsonPath('data.tax_rate', 0.11)
            ->assertJsonPath('data.max_offline_days', 3);

        $this->assertNotNull($res->json('data.server_time'));
        $this->assertCount(1, $res->json('data.categories'));
    }

    public function test_paket_free_dibatasi_50_produk_terbaru(): void
    {
        $toko  = $this->toko('Warung A');
        $admin = $this->member($toko, 'admin');
        for ($i = 0; $i < 55; $i++) {
            $p = $this->produk($toko);
            $p->created_at = now()->subMinutes(100 - $i);
            $p->save();
        }
        Sanctum::actingAs($admin);

        $res = $this->getJson('/api/sync/catalog')->assertOk()->assertJsonPath('data.plan', 'free');
        $this->assertCount(50, $res->json('data.products'));
        $this->assertCount(50, $res->json('data.product_ids'));

        $terlama = Product::orderBy('created_at')->first();
        $this->assertNotContains($terlama->id, $res->json('data.product_ids'));
    }

    public function test_paket_pro_tidak_dibatasi(): void
    {
        $toko  = $this->toko('Warung A');
        $admin = $this->member($toko, 'admin');
        $admin->update(['subscription_plan' => 'pro']);
        for ($i = 0; $i < 55; $i++) {
            $this->produk($toko);
        }
        Sanctum::actingAs($admin);

        $res = $this->getJson('/api/sync/catalog')->assertOk()->assertJsonPath('data.plan', 'pro');
        $this->assertCount(55, $res->json('data.products'));
    }

    public function test_delta_hanya_yang_berubah_tapi_ids_lengkap(): void
    {
        $toko  = $this->toko('Warung A');
        $lama  = $this->produk($toko);
        $ubah  = $this->produk($toko);
        $hapus = $this->produk($toko);
        Product::query()->update(['updated_at' => now()->subHour()]);
        Sanctum::actingAs($this->member($toko));

        $since = now()->subMinutes(10)->toIso8601String();
        $ubah->update(['price' => 9999]);
        $hapus->update(['is_active' => false]);

        $res = $this->getJson('/api/sync/catalog?since=' . urlencode($since))->assertOk()
            ->assertJsonPath('data.full', false)
            ->assertJsonCount(1, 'data.products')
            ->assertJsonPath('data.products.0.id', $ubah->id)
            ->assertJsonPath('data.products.0.price', 9999);

        $ids = $res->json('data.product_ids');
        sort($ids);
        $this->assertSame([$lama->id, $ubah->id], $ids);
    }

    public function test_stok_berkurang_dari_penjualan_masuk_delta(): void
    {
        Queue::fake();
        $toko   = $this->toko('Warung A');
        $kasir  = $this->member($toko);
        $produk = $this->produk($toko);
        Product::query()->update(['updated_at' => now()->subHour()]);
        Shift::create([
            'tenant_id' => $toko->id, 'user_id' => $kasir->id, 'shift_number' => 1,
            'shift_name' => 'Pagi', 'status' => 'open', 'opened_at' => now(), 'opening_balance' => 0,
        ]);
        Sanctum::actingAs($kasir);

        $since = now()->subMinutes(10)->toIso8601String();
        $this->postJson('/api/sync/orders', ['orders' => [[
            'client_uuid' => (string) Str::uuid(), 'device_created_at' => now()->toIso8601String(),
            'payment_method' => 'cash', 'items' => [['product_id' => $produk->id, 'quantity' => 4]],
        ]]])->assertOk();

        $this->getJson('/api/sync/catalog?since=' . urlencode($since))
            ->assertJsonPath('data.products.0.stock', 6);
    }

    public function test_hanya_staf_toko(): void
    {
        $toko = $this->toko('Warung A');

        Sanctum::actingAs($this->member($toko, 'user'));
        $this->getJson('/api/sync/catalog')->assertStatus(403);

        Sanctum::actingAs(User::factory()->create(['tenant_id' => null, 'role' => 'developer']));
        $this->getJson('/api/sync/catalog')->assertStatus(403);
    }

    public function test_daftar_order_menampilkan_dan_memfilter_order_offline(): void
    {
        Queue::fake();
        $toko   = $this->toko('Warung A');
        $admin  = $this->member($toko, 'admin');
        $produk = $this->produk($toko, ['stock' => 1]);
        Sanctum::actingAs($admin);

        // Tanpa shift → order offline ditandai no_shift + stock_negative
        $this->postJson('/api/sync/orders', ['orders' => [[
            'client_uuid' => (string) Str::uuid(), 'device_created_at' => now()->toIso8601String(),
            'created_offline' => true,
            'payment_method' => 'cash', 'items' => [['product_id' => $produk->id, 'quantity' => 3]],
        ]]])->assertOk();

        Order::create([
            'tenant_id' => $toko->id, 'user_id' => $admin->id, 'order_number' => 'ORD-ONLINE-1',
            'status' => 'paid', 'subtotal' => 1, 'tax' => 0, 'total' => 1,
        ]);

        $this->getJson('/api/orders')->assertOk()->assertJsonCount(2, 'data');

        $this->getJson('/api/orders?source=offline')->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.source', 'offline')
            ->assertJsonPath('data.0.sync_flags.0.type', 'stock_negative');

        $this->getJson('/api/orders?flagged=1')->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/orders?source=online')->assertOk()
            ->assertJsonPath('data.0.source', 'online')
            ->assertJsonPath('data.0.sync_flags', []);
    }
}
