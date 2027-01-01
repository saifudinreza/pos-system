<?php

namespace Tests\Feature;

use App\Models\Order;
use App\Models\Product;
use App\Models\Shift;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class ShiftTenantTest extends TestCase
{
    use RefreshDatabase;

    private function makeTenant(string $name): Tenant
    {
        return Tenant::create(['name' => $name, 'slug' => str()->slug($name)]);
    }

    private function makeUser(Tenant $tenant, string $role = 'kasir'): User
    {
        return User::factory()->create([
            'tenant_id' => $tenant->id,
            'role'      => $role,
        ]);
    }

    private function makeProduct(Tenant $tenant): Product
    {
        $category = $tenant->categories()->create(['name' => 'Kategori ' . $tenant->name, 'is_active' => true]);

        return $tenant->products()->create([
            'category_id' => $category->id,
            'name'        => 'Produk ' . $tenant->name,
            'sku'         => 'SKU-' . strtoupper(str()->random(6)),
            'price'       => 10000,
            'stock'       => 50,
            'stock_alert' => 5,
            'is_active'   => true,
        ]);
    }

    private function openShift(Tenant $tenant, User $user): Shift
    {
        return Shift::create([
            'tenant_id'       => $tenant->id,
            'user_id'         => $user->id,
            'shift_number'    => 1,
            'shift_name'      => 'Pagi',
            'status'          => 'open',
            'opened_at'       => now(),
            'opening_balance' => 0,
        ]);
    }

    /** Buka shift pada jam WIB tertentu, lalu cek is_stale pada jam WIB lain. */
    private function assertStale(bool $expected, string $openedAt, string $now, ?string $start, ?string $end): void
    {
        $wib = fn(string $at) => \Carbon\Carbon::parse($at, 'Asia/Jakarta')->utc();
        $tenant = $this->makeTenant('Toko Basi ' . str()->random(6));
        $kasir  = $this->makeUser($tenant);
        Sanctum::actingAs($kasir);

        $this->travelTo($wib($openedAt));
        $this->openShift($tenant, $kasir)->update(['start_time' => $start, 'end_time' => $end]);

        $this->travelTo($wib($now));
        $this->getJson('/api/shifts/current')
            ->assertOk()
            ->assertJsonPath('data.is_stale', $expected)
            ->assertJsonPath('data.user.name', $kasir->name);
    }

    public function test_shift_hari_ini_tidak_basi(): void
    {
        $this->assertStale(false, '2026-12-12 07:00', '2026-12-12 20:00', '07:00:00', '16:00:00');
    }

    public function test_shift_kemarin_basi(): void
    {
        $this->assertStale(true, '2026-12-11 07:00', '2026-12-12 06:00', '07:00:00', '16:00:00');
        // Tanpa jam shift: baru basi setelah 24 jam
        $this->assertStale(false, '2026-12-11 20:00', '2026-12-12 09:00', null, null);
        $this->assertStale(true, '2026-12-11 07:00', '2026-12-12 09:00', null, null);
    }

    public function test_shift_malam_yang_masih_berjalan_tidak_basi(): void
    {
        $this->assertStale(false, '2026-12-11 22:00', '2026-12-12 03:00', '22:00:00', '06:00:00');
        $this->assertStale(false, '2026-12-12 01:00', '2026-12-12 05:00', '22:00:00', '06:00:00');
        $this->assertStale(true, '2026-12-11 22:00', '2026-12-12 07:00', '22:00:00', '06:00:00');
    }

    public function test_shift_terbuka_toko_lain_tidak_muncul(): void
    {
        $tenant = $this->makeTenant('Toko Punya Shift');
        $this->openShift($tenant, $this->makeUser($tenant))->update(['opened_at' => now()->subDays(3)]);

        Sanctum::actingAs($this->makeUser($this->makeTenant('Toko Tanpa Shift')));
        $this->getJson('/api/shifts/current')->assertOk()->assertJsonPath('data', null);
    }

    public function test_buka_shift_mengembalikan_nama_pembuka(): void
    {
        $kasir = $this->makeUser($this->makeTenant('Toko Buka'));
        Sanctum::actingAs($kasir);

        $this->postJson('/api/shifts/open', [
            'shift_name' => 'Pagi', 'start_time' => '07:00', 'end_time' => '16:00', 'opening_balance' => 0,
        ])->assertCreated()->assertJsonPath('data.user.name', $kasir->name);
    }

    public function test_jam_shift_dibandingkan_dengan_waktu_wib_bukan_utc(): void
    {
        $tenant = $this->makeTenant('Toko WIB');
        $kasir  = $this->makeUser($tenant);
        Sanctum::actingAs($kasir);

        // 16:00 UTC = 23:00 WIB → masih di dalam shift Malam 17:00–23:59
        $this->travelTo(\Carbon\Carbon::parse('2026-12-12 16:00:00', 'UTC'));
        $shift = $this->openShift($tenant, $kasir);
        $shift->update(['start_time' => '17:00:00', 'end_time' => '23:59:00']);

        $this->getJson('/api/shifts/current')
            ->assertOk()
            ->assertJsonPath('within_window', true)
            ->assertJsonPath('data.opened_at', '12 Des 2026 23:00');

        // 01:00 UTC = 08:00 WIB → di luar shift Malam
        $this->travelTo(\Carbon\Carbon::parse('2026-12-13 01:00:00', 'UTC'));
        $this->getJson('/api/shifts/current')->assertJsonPath('within_window', false);
    }

    public function test_order_rejected_when_no_open_shift_in_tenant(): void
    {
        $tenantA = $this->makeTenant('Toko A');
        $adminA  = $this->makeUser($tenantA, 'admin');
        $product = $this->makeProduct($tenantA);

        Sanctum::actingAs($adminA);

        $response = $this->postJson('/api/orders', [
            'items' => [
                ['product_id' => $product->id, 'quantity' => 1],
            ],
        ]);

        $response->assertStatus(422)->assertJsonPath('no_shift', true);
    }

    public function test_shift_is_shared_across_all_kasir_in_same_tenant(): void
    {
        $tenantA = $this->makeTenant('Toko A');
        $kasirA  = $this->makeUser($tenantA, 'kasir');
        $kasirB  = $this->makeUser($tenantA, 'kasir');
        $product = $this->makeProduct($tenantA);

        // Kasir A buka shift
        $this->openShift($tenantA, $kasirA);

        // Kasir B bisa checkout dengan shift milik kasir A (shift per-tenant)
        Sanctum::actingAs($kasirB);

        $response = $this->postJson('/api/orders', [
            'items' => [
                ['product_id' => $product->id, 'quantity' => 2],
            ],
        ]);

        $response->assertStatus(201);
        $this->assertDatabaseHas('orders', [
            'tenant_id' => $tenantA->id,
            'user_id'   => $kasirB->id,
        ]);
    }

    public function test_shift_of_another_tenant_is_not_visible(): void
    {
        $tenantA = $this->makeTenant('Toko A');
        $tenantB = $this->makeTenant('Toko B');
        $kasirA  = $this->makeUser($tenantA, 'kasir');
        $kasirB  = $this->makeUser($tenantB, 'kasir');
        $product = $this->makeProduct($tenantA);

        // Hanya tenant B yang punya shift aktif, kasir A tidak boleh melihatnya
        $this->openShift($tenantB, $kasirB);

        Sanctum::actingAs($kasirA);

        $response = $this->postJson('/api/orders', [
            'items' => [
                ['product_id' => $product->id, 'quantity' => 1],
            ],
        ]);

        $response->assertStatus(422)->assertJsonPath('no_shift', true);
    }

    public function test_orders_index_only_shows_own_tenant(): void
    {
        $tenantA = $this->makeTenant('Toko A');
        $tenantB = $this->makeTenant('Toko B');
        $adminA  = $this->makeUser($tenantA, 'admin');
        $kasirB  = $this->makeUser($tenantB, 'kasir');

        Order::create([
            'tenant_id'    => $tenantA->id,
            'user_id'      => $adminA->id,
            'order_number' => 'ORD-' . strtoupper(str()->random(8)),
            'status'       => 'pending',
            'subtotal'     => 10000,
            'tax'          => 1100,
            'total'        => 11100,
        ]);
        Order::create([
            'tenant_id'    => $tenantB->id,
            'user_id'      => $kasirB->id,
            'order_number' => 'ORD-' . strtoupper(str()->random(8)),
            'status'       => 'pending',
            'subtotal'     => 20000,
            'tax'          => 2200,
            'total'        => 22200,
        ]);

        Sanctum::actingAs($adminA);

        $response = $this->getJson('/api/orders');
        $response->assertOk()->assertJsonCount(1, 'data');
    }
}
