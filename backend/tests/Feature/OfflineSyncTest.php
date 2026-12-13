<?php

namespace Tests\Feature;

use App\Jobs\SendWhatsAppReceipt;
use App\Models\InventoryMovement;
use App\Models\Order;
use App\Models\Product;
use App\Models\Shift;
use App\Models\Tenant;
use App\Models\Transaction;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * POST /api/sync/orders, sinkronisasi order kasir offline (docs/offline-pwa-plan.md).
 */
class OfflineSyncTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Queue::fake();
    }

    private function toko(string $name): Tenant
    {
        return Tenant::create(['name' => $name, 'slug' => Str::slug($name), 'is_active' => true]);
    }

    private function member(Tenant $tenant, string $role = 'kasir'): User
    {
        return User::factory()->create(['tenant_id' => $tenant->id, 'role' => $role]);
    }

    private function produk(Tenant $tenant, int $stock = 10, int $price = 10000): Product
    {
        $category = $tenant->categories()->create(['name' => 'Kat ' . Str::random(4), 'is_active' => true]);

        return $tenant->products()->create([
            'category_id' => $category->id,
            'name'        => 'Produk ' . Str::random(4),
            'sku'         => 'SKU-' . strtoupper(Str::random(6)),
            'price'       => $price,
            'cost'        => 6000,
            'stock'       => $stock,
            'stock_alert' => 2,
            'is_active'   => true,
        ]);
    }

    private function shift(Tenant $tenant, User $user, string $status = 'open'): Shift
    {
        return Shift::create([
            'tenant_id'       => $tenant->id,
            'user_id'         => $user->id,
            'shift_number'    => 1,
            'shift_name'      => 'Pagi',
            'status'          => $status,
            'opened_at'       => now()->subHours(3),
            'closed_at'       => $status === 'closed' ? now()->subHour() : null,
            'opening_balance' => 0,
        ]);
    }

    private function orderOffline(array $items, array $extra = []): array
    {
        return array_merge([
            'client_uuid'       => (string) Str::uuid(),
            'device_created_at' => now()->subHours(2)->toIso8601String(),
            'payment_method'    => 'cash',
            'amount_tendered'   => 50000,
            'created_offline'   => true,
            'items'             => $items,
        ], $extra);
    }

    private function sync(array ...$orders)
    {
        return $this->postJson('/api/sync/orders', ['orders' => $orders]);
    }

    public function test_order_offline_tersimpan_lengkap_dengan_jam_perangkat(): void
    {
        $toko   = $this->toko('Warung A');
        $kasir  = $this->member($toko);
        $shift  = $this->shift($toko, $kasir);
        $produk = $this->produk($toko, 10, 10000);
        Sanctum::actingAs($kasir);

        $jam     = now()->subHours(2)->startOfSecond();
        $payload = $this->orderOffline(
            [['product_id' => $produk->id, 'quantity' => 3, 'price_seen' => 10000]],
            ['device_created_at' => $jam->toIso8601String(), 'shift_id' => $shift->id]
        );

        $res = $this->sync($payload)->assertOk()
            ->assertJsonPath('data.results.0.status', 'created')
            ->assertJsonPath('data.results.0.flags', []);

        $order = Order::where('client_uuid', $payload['client_uuid'])->firstOrFail();
        $this->assertSame($res->json('data.results.0.order_number'), $order->order_number);
        $this->assertSame('offline', $order->source);
        $this->assertSame('paid', $order->status);
        $this->assertSame($shift->id, $order->shift_id);
        $this->assertEquals(30000, (float) $order->subtotal);
        $this->assertEquals(33300, (float) $order->total);
        $this->assertTrue($order->created_at->equalTo($jam), 'created_at = jam transaksi di perangkat');

        $trx = Transaction::where('order_id', $order->id)->firstOrFail();
        $this->assertSame('settlement', $trx->status);
        $this->assertSame('cash', $trx->payment_method);
        $this->assertTrue($trx->paid_at->equalTo($jam));

        $this->assertSame(7, $produk->fresh()->stock);
        $movement = InventoryMovement::where('ref_id', $order->id)->where('type', 'sale')->firstOrFail();
        $this->assertSame(10, (int) $movement->before_stock);
        $this->assertSame(7, (int) $movement->after_stock);
    }

    public function test_order_yang_terkirim_langsung_tercatat_online(): void
    {
        $toko   = $this->toko('Warung A');
        $kasir  = $this->member($toko);
        $this->shift($toko, $kasir);
        $produk = $this->produk($toko);
        Sanctum::actingAs($kasir);

        $res = $this->sync($this->orderOffline(
            [['product_id' => $produk->id, 'quantity' => 1]],
            ['created_offline' => false]
        ))->assertOk();

        $this->assertSame('online', Order::find($res->json('data.results.0.order_id'))->source);
    }

    public function test_kirim_ulang_client_uuid_sama_tidak_dobel(): void
    {
        $toko   = $this->toko('Warung A');
        $kasir  = $this->member($toko);
        $this->shift($toko, $kasir);
        $produk = $this->produk($toko, 10);
        Sanctum::actingAs($kasir);

        $payload = $this->orderOffline([['product_id' => $produk->id, 'quantity' => 2]]);
        $first   = $this->sync($payload)->assertOk()->json('data.results.0');

        $this->sync($payload)->assertOk()
            ->assertJsonPath('data.results.0.status', 'duplicate')
            ->assertJsonPath('data.results.0.order_number', $first['order_number']);

        $this->assertSame(1, Order::where('client_uuid', $payload['client_uuid'])->count());
        $this->assertSame(8, $produk->fresh()->stock);
    }

    public function test_client_uuid_huruf_besar_dianggap_sama(): void
    {
        $toko   = $this->toko('Warung A');
        $kasir  = $this->member($toko);
        $this->shift($toko, $kasir);
        $produk = $this->produk($toko, 10);
        Sanctum::actingAs($kasir);

        $payload = $this->orderOffline([['product_id' => $produk->id, 'quantity' => 1]]);
        $this->sync($payload)->assertOk();

        $payload['client_uuid'] = strtoupper($payload['client_uuid']);
        $this->sync($payload)->assertJsonPath('data.results.0.status', 'duplicate');
        $this->assertSame(9, $produk->fresh()->stock);
    }

    public function test_stok_kurang_tetap_dicatat_dan_ditandai(): void
    {
        $toko   = $this->toko('Warung A');
        $kasir  = $this->member($toko);
        $this->shift($toko, $kasir);
        $produk = $this->produk($toko, 1);
        Sanctum::actingAs($kasir);

        $this->sync($this->orderOffline([['product_id' => $produk->id, 'quantity' => 3]]))
            ->assertOk()
            ->assertJsonPath('data.results.0.status', 'created')
            ->assertJsonPath('data.results.0.flags.0.type', 'stock_negative');

        $this->assertSame(-2, $produk->fresh()->stock);
    }

    public function test_harga_server_dipakai_bila_harga_berubah(): void
    {
        $toko   = $this->toko('Warung A');
        $kasir  = $this->member($toko);
        $this->shift($toko, $kasir);
        $produk = $this->produk($toko, 10, 12000);
        Sanctum::actingAs($kasir);

        $res = $this->sync($this->orderOffline([['product_id' => $produk->id, 'quantity' => 1, 'price_seen' => 10000]]))
            ->assertOk()
            ->assertJsonPath('data.results.0.flags.0.type', 'price_changed');

        $order = Order::find($res->json('data.results.0.order_id'));
        $this->assertEquals(12000, (float) $order->subtotal);
        $this->assertEquals(12000, (float) $order->items()->first()->price);
    }

    public function test_produk_nonaktif_tetap_dicatat_dan_ditandai(): void
    {
        $toko   = $this->toko('Warung A');
        $kasir  = $this->member($toko);
        $this->shift($toko, $kasir);
        $produk = $this->produk($toko, 10);
        $produk->update(['is_active' => false]);
        Sanctum::actingAs($kasir);

        $this->sync($this->orderOffline([['product_id' => $produk->id, 'quantity' => 1]]))
            ->assertJsonPath('data.results.0.status', 'created')
            ->assertJsonPath('data.results.0.flags.0.type', 'product_inactive');
    }

    public function test_produk_toko_lain_ditolak_tanpa_menggagalkan_order_lain(): void
    {
        $tokoA  = $this->toko('Warung A');
        $tokoB  = $this->toko('Warung B');
        $kasir  = $this->member($tokoA);
        $this->shift($tokoA, $kasir);
        $milikA = $this->produk($tokoA, 10);
        $milikB = $this->produk($tokoB, 10);
        Sanctum::actingAs($kasir);

        $this->sync(
            $this->orderOffline([['product_id' => $milikA->id, 'quantity' => 1], ['product_id' => $milikB->id, 'quantity' => 1]]),
            $this->orderOffline([['product_id' => $milikA->id, 'quantity' => 2]])
        )->assertOk()
            ->assertJsonPath('data.results.0.status', 'rejected')
            ->assertJsonPath('data.results.1.status', 'created');

        // Order yang ditolak di-rollback utuh: stok A hanya berkurang 2, stok B utuh
        $this->assertSame(8, $milikA->fresh()->stock);
        $this->assertSame(10, Product::withoutGlobalScopes()->find($milikB->id)->stock);
        $this->assertSame(1, Order::count());
    }

    public function test_client_uuid_milik_toko_lain_ditolak_tanpa_bocor(): void
    {
        $tokoA = $this->toko('Warung A');
        $tokoB = $this->toko('Warung B');
        $kasirA = $this->member($tokoA);
        $kasirB = $this->member($tokoB);
        $this->shift($tokoA, $kasirA);
        $this->shift($tokoB, $kasirB);

        $payload = $this->orderOffline([['product_id' => $this->produk($tokoA)->id, 'quantity' => 1]]);
        Sanctum::actingAs($kasirA);
        $this->sync($payload)->assertJsonPath('data.results.0.status', 'created');

        $payload['items'] = [['product_id' => $this->produk($tokoB)->id, 'quantity' => 1]];
        Sanctum::actingAs($kasirB);
        $res = $this->sync($payload)->assertOk()->assertJsonPath('data.results.0.status', 'rejected');
        $this->assertArrayNotHasKey('order_number', $res->json('data.results.0'));
    }

    public function test_jam_perangkat_di_masa_depan_diganti_jam_server(): void
    {
        $toko   = $this->toko('Warung A');
        $kasir  = $this->member($toko);
        $this->shift($toko, $kasir);
        $produk = $this->produk($toko);
        Sanctum::actingAs($kasir);

        $res = $this->sync($this->orderOffline(
            [['product_id' => $produk->id, 'quantity' => 1]],
            ['device_created_at' => now()->addDays(2)->toIso8601String()]
        ))->assertJsonPath('data.results.0.flags.0.type', 'clock_skew');

        $order = Order::find($res->json('data.results.0.order_id'));
        $this->assertTrue($order->created_at->diffInMinutes(now(), true) < 1);
        $this->assertTrue($order->device_created_at->isFuture());
    }

    public function test_sync_lewat_batas_offline_ditandai_late_sync(): void
    {
        $toko   = $this->toko('Warung A');
        $kasir  = $this->member($toko);
        $this->shift($toko, $kasir);
        $produk = $this->produk($toko);
        Sanctum::actingAs($kasir);

        $jam = now()->subDays(4)->startOfSecond();
        $res = $this->sync($this->orderOffline(
            [['product_id' => $produk->id, 'quantity' => 1]],
            ['device_created_at' => $jam->toIso8601String()]
        ))->assertJsonPath('data.results.0.flags.0.type', 'late_sync');

        $this->assertTrue(Order::find($res->json('data.results.0.order_id'))->created_at->equalTo($jam));
    }

    public function test_tanpa_shift_terbuka_order_tetap_masuk_dan_ditandai(): void
    {
        $toko   = $this->toko('Warung A');
        $kasir  = $this->member($toko);
        $produk = $this->produk($toko);
        Sanctum::actingAs($kasir);

        $res = $this->sync($this->orderOffline([['product_id' => $produk->id, 'quantity' => 1]]))
            ->assertJsonPath('data.results.0.status', 'created')
            ->assertJsonPath('data.results.0.flags.0.type', 'no_shift');

        $this->assertNull(Order::find($res->json('data.results.0.order_id'))->shift_id);
    }

    public function test_shift_sudah_ditutup_ditandai(): void
    {
        $toko   = $this->toko('Warung A');
        $kasir  = $this->member($toko);
        $tutup  = $this->shift($toko, $kasir, 'closed');
        $produk = $this->produk($toko);
        Sanctum::actingAs($kasir);

        $this->sync($this->orderOffline([['product_id' => $produk->id, 'quantity' => 1]], ['shift_id' => $tutup->id]))
            ->assertJsonPath('data.results.0.flags.0.type', 'shift_closed')
            ->assertJsonPath('data.results.0.flags.0.shift_id', $tutup->id);
    }

    public function test_shift_toko_lain_diganti_shift_toko_sendiri(): void
    {
        $tokoA  = $this->toko('Warung A');
        $tokoB  = $this->toko('Warung B');
        $kasirA = $this->member($tokoA);
        $milikA = $this->shift($tokoA, $kasirA);
        $milikB = $this->shift($tokoB, $this->member($tokoB));
        $produk = $this->produk($tokoA);
        Sanctum::actingAs($kasirA);

        $res = $this->sync($this->orderOffline([['product_id' => $produk->id, 'quantity' => 1]], ['shift_id' => $milikB->id]))
            ->assertJsonPath('data.results.0.flags.0.type', 'shift_reassigned');

        $this->assertSame($milikA->id, Order::find($res->json('data.results.0.order_id'))->shift_id);
    }

    public function test_qris_toko_tercatat_dan_midtrans_ditolak(): void
    {
        $toko   = $this->toko('Warung A');
        $kasir  = $this->member($toko);
        $this->shift($toko, $kasir);
        $produk = $this->produk($toko);
        Sanctum::actingAs($kasir);

        $res = $this->sync($this->orderOffline([['product_id' => $produk->id, 'quantity' => 1]], ['payment_method' => 'qris']))
            ->assertOk();
        $this->assertSame('qris', Transaction::where('order_id', $res->json('data.results.0.order_id'))->value('payment_method'));

        $this->sync($this->orderOffline([['product_id' => $produk->id, 'quantity' => 1]], ['payment_method' => 'gopay']))
            ->assertStatus(422);
    }

    public function test_produk_sama_dua_baris_digabung(): void
    {
        $toko   = $this->toko('Warung A');
        $kasir  = $this->member($toko);
        $this->shift($toko, $kasir);
        $produk = $this->produk($toko, 10);
        Sanctum::actingAs($kasir);

        $res = $this->sync($this->orderOffline([
            ['product_id' => $produk->id, 'quantity' => 1],
            ['product_id' => $produk->id, 'quantity' => 2],
        ]))->assertOk();

        $order = Order::find($res->json('data.results.0.order_id'));
        $this->assertSame(1, $order->items()->count());
        $this->assertSame(3, (int) $order->items()->first()->quantity);
        $this->assertSame(7, $produk->fresh()->stock);
    }

    public function test_struk_whatsapp_dikirim_bila_ada_nomor_hp(): void
    {
        $toko   = $this->toko('Warung A');
        $kasir  = $this->member($toko);
        $this->shift($toko, $kasir);
        $produk = $this->produk($toko);
        Sanctum::actingAs($kasir);

        $this->sync(
            $this->orderOffline([['product_id' => $produk->id, 'quantity' => 1]], ['customer_phone' => '08123456789']),
            $this->orderOffline([['product_id' => $produk->id, 'quantity' => 1]])
        )->assertOk();

        Queue::assertPushed(SendWhatsAppReceipt::class, 1);
    }

    public function test_hanya_staf_toko_yang_boleh_sync(): void
    {
        $toko   = $this->toko('Warung A');
        $produk = $this->produk($toko);
        $order  = $this->orderOffline([['product_id' => $produk->id, 'quantity' => 1]]);

        Sanctum::actingAs($this->member($toko, 'user'));
        $this->sync($order)->assertStatus(403);

        Sanctum::actingAs(User::factory()->create(['tenant_id' => null, 'role' => 'developer']));
        $this->sync($order)->assertStatus(403);

        $this->assertSame(0, Order::withoutGlobalScopes()->count());
    }

    public function test_payload_tidak_valid_ditolak_422(): void
    {
        $toko  = $this->toko('Warung A');
        Sanctum::actingAs($this->member($toko));

        $this->postJson('/api/sync/orders', ['orders' => []])->assertStatus(422);

        $uuid = (string) Str::uuid();
        $produk = $this->produk($toko);
        $this->sync(
            $this->orderOffline([['product_id' => $produk->id, 'quantity' => 1]], ['client_uuid' => $uuid]),
            $this->orderOffline([['product_id' => $produk->id, 'quantity' => 1]], ['client_uuid' => $uuid])
        )->assertStatus(422);
    }

    public function test_nomor_order_baru_unik_dan_berformat(): void
    {
        $numbers = [];
        for ($i = 0; $i < 300; $i++) {
            $numbers[] = Order::generateOrderNumber();
        }

        $this->assertCount(300, array_unique($numbers));
        foreach ($numbers as $n) {
            $this->assertMatchesRegularExpression('/^ORD-\d{8}-[0-9A-HJKMNP-TV-Z]{6}$/', $n);
        }
    }
}
