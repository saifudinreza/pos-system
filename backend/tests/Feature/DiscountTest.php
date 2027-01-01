<?php

namespace Tests\Feature;

use App\Http\Controllers\Api\TransactionController;
use App\Models\Order;
use App\Models\Product;
use App\Models\Shift;
use App\Models\Tenant;
use App\Models\User;
use App\Services\WhatsAppService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Issue #94: diskon per transaksi (rupiah), PPN dari harga setelah diskon. */
class DiscountTest extends TestCase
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
        $admin   = User::factory()->create(['tenant_id' => $tenant->id, 'role' => 'admin', 'subscription_plan' => 'pro']);
        $cat     = $tenant->categories()->create(['name' => 'Minuman', 'is_active' => true]);
        $product = $tenant->products()->create([
            'category_id' => $cat->id, 'name' => 'Es Teh', 'sku' => 'ET-1',
            'price' => 10000, 'cost' => 6000, 'stock' => 20, 'stock_alert' => 2, 'is_active' => true,
        ]);
        Shift::create([
            'tenant_id' => $tenant->id, 'user_id' => $admin->id, 'shift_number' => 1, 'shift_name' => 'Pagi',
            'status' => 'open', 'opened_at' => now(), 'opening_balance' => 0,
        ]);

        return [$tenant, $admin, $product];
    }

    private function order(mixed $discount = null, int $qty = 2)
    {
        $payload = ['items' => [['product_id' => $this->product->id, 'quantity' => $qty]]];
        if ($discount !== null) {
            $payload['discount'] = $discount;
        }

        return $this->postJson('/api/orders', $payload);
    }

    private function sell(int $discount): Order
    {
        $id = $this->order($discount)->assertCreated()->json('data.id');
        $this->patchJson("/api/orders/{$id}/status", ['status' => 'paid', 'payment_method' => 'cash'])->assertOk();

        return Order::find($id);
    }

    private function offline(array $extra = []): array
    {
        return array_merge([
            'client_uuid'       => (string) Str::uuid(),
            'device_created_at' => now()->toIso8601String(),
            'payment_method'    => 'cash',
            'tax_rate'          => 0.11,
            'items'             => [['product_id' => $this->product->id, 'quantity' => 2]],
        ], $extra);
    }

    private function assertMoney(Order $order, int $discount, int $tax, int $total): void
    {
        $this->assertEquals($discount, $order->discount);
        $this->assertEquals($tax, $order->tax);
        $this->assertEquals($total, $order->total);
    }

    public function test_pajak_dihitung_setelah_diskon(): void
    {
        $id = $this->order(5000)->assertCreated()
            ->assertJsonPath('data.discount', '5000.00')->json('data.id');

        $this->assertMoney(Order::find($id), 5000, 1650, 16650);
    }

    public function test_tanpa_diskon_tetap_seperti_dulu(): void
    {
        $id = $this->order()->assertCreated()->json('data.id');

        $this->assertMoney(Order::find($id), 0, 2200, 22200);
    }

    public function test_ppn_mati_dan_diskon_penuh(): void
    {
        $this->tenant->update(['tax_enabled' => false]);

        $id = $this->order(20000)->assertCreated()->json('data.id');

        $this->assertMoney(Order::find($id), 20000, 0, 0);
    }

    public function test_diskon_tidak_valid_ditolak_dan_stok_utuh(): void
    {
        foreach ([20001, -1, 100.5] as $discount) {
            $this->order($discount)->assertStatus(422);
        }

        $this->assertSame(0, Order::count());
        $this->assertSame(20, $this->product->fresh()->stock);
    }

    public function test_laporan_shift_dan_laba_memakai_diskon(): void
    {
        $this->sell(5000);
        $this->sell(0);
        // Order toko lain tidak boleh ikut terhitung
        [, $other, $product] = $this->makeStore('Toko B');
        Sanctum::actingAs($other);
        $this->product = $product;
        $this->sell(9000);
        Sanctum::actingAs($this->admin);

        $today   = \App\Support\BusinessTime::today();
        $report  = $this->getJson("/api/reports/sales?date_from={$today}&date_to={$today}")->assertOk();
        $summary = $report->json('data.summary');

        $this->assertEquals(35000, $summary['total_revenue']);   // 40000 - 5000
        $this->assertEquals(5000, $summary['total_discount']);
        $this->assertEquals(3850, $summary['total_tax']);
        $this->assertEquals(38850, $summary['total_received']);
        $this->assertEquals(11000, $summary['gross_profit']);    // 35000 - 24000
        $this->assertEquals(35000, $report->json('data.chart_data.0.total_revenue'));

        $shift = Shift::where('tenant_id', $this->tenant->id)->value('id');
        $sales = $this->getJson("/api/shifts/{$shift}/report")->assertOk()->json('data.sales_summary');

        $this->assertEquals(40000, $sales['gross_sales']);
        $this->assertEquals(5000, $sales['discount']);
        $this->assertEquals(38850, $sales['net_sales']);
    }

    public function test_export_pdf_dan_excel_dengan_diskon(): void
    {
        $this->sell(5000);

        $this->get('/api/reports/sales/download?format=pdf')->assertOk();
        $this->get('/api/reports/sales/download?format=excel')->assertOk();
    }

    public function test_item_midtrans_berjumlah_sama_dengan_total(): void
    {
        $id    = $this->order(5000)->assertCreated()->json('data.id');
        $order = Order::with('items.product')->find($id);

        $items = TransactionController::itemDetails($order);
        $sum   = array_sum(array_map(fn ($i) => $i['price'] * $i['quantity'], $items));

        $this->assertSame((int) $order->total, $sum);
        $this->assertContains(-5000, array_column($items, 'price'));
    }

    public function test_total_nol_ditolak_sebelum_ke_midtrans(): void
    {
        config(['services.midtrans.server_key' => 'kunci-uji', 'services.midtrans.is_production' => false]);
        $id = $this->order(20000)->assertCreated()->json('data.id');

        $this->postJson('/api/transactions', ['order_id' => $id])
            ->assertStatus(422)->assertJsonFragment(['message' => 'Total order Rp 0, tidak bisa dibayar digital. Gunakan pembayaran tunai.']);
    }

    public function test_struk_whatsapp_memuat_diskon(): void
    {
        $order = $this->sell(5000)->load(['items.product', 'user', 'tenant', 'transaction']);
        $build = new \ReflectionMethod(WhatsAppService::class, 'buildReceiptMessage');

        $this->assertStringContainsString('Diskon      : -Rp 5.000', $build->invoke(app(WhatsAppService::class), $order));
    }

    public function test_offline_menyimpan_diskon_dan_kirim_ulang_tidak_berubah(): void
    {
        $payload = $this->offline(['discount' => 5000]);

        $this->postJson('/api/sync/orders', ['orders' => [$payload]])->assertOk()
            ->assertJsonPath('data.results.0.status', 'created')
            ->assertJsonPath('data.results.0.flags', []);
        $this->postJson('/api/sync/orders', ['orders' => [$payload]])->assertOk()
            ->assertJsonPath('data.results.0.status', 'duplicate');

        $this->assertSame(1, Order::count());
        $this->assertSame(18, $this->product->fresh()->stock);
        $order = Order::with('transaction')->first();
        $this->assertMoney($order, 5000, 1650, 16650);
        $this->assertEquals(16650, $order->transaction->amount);
    }

    public function test_offline_klien_lama_tanpa_diskon(): void
    {
        $this->postJson('/api/sync/orders', ['orders' => [$this->offline()]])->assertOk();

        $this->assertMoney(Order::first(), 0, 2200, 22200);
    }

    public function test_katalog_mengumumkan_dukungan_diskon(): void
    {
        $this->getJson('/api/sync/catalog')->assertOk()->assertJsonPath('data.discount_supported', true);
    }

    public function test_total_beda_dengan_yang_ditagih_ditandai(): void
    {
        $this->product->update(['price' => 12000]); // harga naik selagi kasir offline

        $this->postJson('/api/sync/orders', ['orders' => [$this->offline(['discount' => 5000, 'total_seen' => 16650])]])
            ->assertOk()
            ->assertJsonPath('data.results.0.discount', 5000)
            ->assertJsonPath('data.results.0.total', 21090)
            ->assertJsonFragment(['type' => 'total_changed', 'total_seen' => 16650, 'total' => 21090]);

        $this->assertContains('total_changed', array_column(Order::first()->sync_flags, 'type'));
    }

    public function test_total_sama_atau_tanpa_total_seen_tidak_ditandai(): void
    {
        $this->postJson('/api/sync/orders', ['orders' => [$this->offline(['total_seen' => 22200]), $this->offline()]])
            ->assertOk()
            ->assertJsonPath('data.results.0.flags', [])
            ->assertJsonPath('data.results.1.flags', []);
    }

    public function test_kasir_pembuat_order_offline_hanya_dari_toko_yang_sama(): void
    {
        $kasir = User::factory()->create(['tenant_id' => $this->tenant->id, 'role' => 'kasir']);
        [, $orangLain] = $this->makeStore('Toko B');

        foreach ([$kasir->id, $orangLain->id, null] as $creator) {
            $this->postJson('/api/sync/orders', ['orders' => [$this->offline(['created_by' => $creator])]])
                ->assertOk()->assertJsonPath('data.results.0.status', 'created');
        }

        $this->assertSame([$kasir->id, $this->admin->id, $this->admin->id], Order::orderBy('id')->pluck('user_id')->all());
    }

    public function test_produk_terlaris_tidak_mengirim_laba_kotor_per_produk(): void
    {
        $this->sell(5000);
        $today = \App\Support\BusinessTime::today();

        $top = $this->getJson("/api/reports/sales?date_from={$today}&date_to={$today}")
            ->assertOk()->json('data.top_products.0');

        $this->assertArrayNotHasKey('profit', $top);
        $this->assertEquals(20000, $top['total_revenue']);
    }

    public function test_offline_diskon_melebihi_subtotal_dibatasi_dan_ditandai(): void
    {
        $this->product->update(['price' => 2000]); // harga turun selagi kasir offline

        $this->postJson('/api/sync/orders', ['orders' => [$this->offline(['discount' => 5000])]])->assertOk()
            ->assertJsonPath('data.results.0.status', 'created')
            ->assertJsonFragment(['type' => 'discount_capped', 'discount_seen' => 5000, 'discount' => 4000]);

        $this->assertMoney(Order::first(), 4000, 0, 0);
    }
}
