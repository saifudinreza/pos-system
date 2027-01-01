<?php

namespace Tests\Feature;

use App\Models\Order;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Tombol WhatsApp di struk kasir: nomor dan isi pesan selalu dari order tersimpan. */
class SendReceiptTest extends TestCase
{
    use RefreshDatabase;

    private User $kasir;

    protected function setUp(): void
    {
        parent::setUp();
        config(['services.fonnte.token' => 'token-tes']);
        Http::preventStrayRequests();
        $this->kasir = $this->makeKasir('Toko A');
    }

    private function makeKasir(string $store): User
    {
        $tenant = Tenant::create(['name' => $store, 'slug' => str()->slug($store)]);

        return User::factory()->create(['tenant_id' => $tenant->id, 'role' => 'kasir']);
    }

    private function makeOrder(User $user, array $extra = []): Order
    {
        return Order::withoutGlobalScopes()->create(array_merge([
            'tenant_id' => $user->tenant_id, 'user_id' => $user->id,
            'order_number' => 'ORD-' . str()->random(8), 'status' => 'paid',
            'subtotal' => 10000, 'tax' => 0, 'total' => 10000, 'customer_phone' => '081200000001',
        ], $extra));
    }

    public function test_receipt_goes_to_the_phone_saved_on_the_order(): void
    {
        Http::fake(['api.fonnte.com/*' => Http::response(['status' => true])]);
        $order = $this->makeOrder($this->kasir);
        Sanctum::actingAs($this->kasir);

        // Nomor dan pesan kiriman browser diabaikan
        $this->postJson("/api/orders/{$order->id}/receipt", ['target' => '089999999999', 'message' => 'promo'])
            ->assertOk();

        Http::assertSentCount(1);
        Http::assertSent(fn ($r) => $r['target'] === '6281200000001'
            && str_contains($r['message'], $order->order_number)
            && ! str_contains($r['message'], 'promo'));
    }

    public function test_requires_login_role_and_own_store(): void
    {
        Http::fake();
        $order = $this->makeOrder($this->kasir);
        $this->postJson("/api/orders/{$order->id}/receipt")->assertUnauthorized();

        Sanctum::actingAs($this->makeKasir('Toko B'));
        $this->postJson("/api/orders/{$order->id}/receipt")->assertNotFound();

        Sanctum::actingAs(User::factory()->create(['tenant_id' => $this->kasir->tenant_id, 'role' => 'user']));
        $this->postJson("/api/orders/{$order->id}/receipt")->assertForbidden();

        Http::assertNothingSent();
    }

    public function test_unpaid_order_or_missing_phone_is_rejected(): void
    {
        Http::fake();
        Sanctum::actingAs($this->kasir);
        foreach ([['status' => 'pending'], ['status' => 'cancelled'], ['customer_phone' => null]] as $extra) {
            $order = $this->makeOrder($this->kasir, $extra);
            $this->postJson("/api/orders/{$order->id}/receipt")->assertStatus(422);
        }
        Http::assertNothingSent();
    }

    private function failureMessage(Order $order): string
    {
        return $this->postJson("/api/orders/{$order->id}/receipt")->assertStatus(422)->json('message');
    }

    public function test_failure_message_matches_the_cause(): void
    {
        $order = $this->makeOrder($this->kasir);
        Sanctum::actingAs($this->kasir);

        $answers = [
            'nomor HP'             => Http::response(['status' => false, 'reason' => 'invalid target']),
            'tidak tersedia'       => Http::response(['message' => 'down'], 500),
            'tidak bisa dihubungi' => Http::failedConnection(),
        ];
        Http::fake(['api.fonnte.com/*' => Http::sequence(array_values($answers))]);
        foreach (array_keys($answers) as $expected) {
            $this->assertStringContainsString($expected, $this->failureMessage($order));
        }

        config(['services.fonnte.token' => '']);
        $this->app->forgetInstance(\App\Services\WhatsAppService::class);
        $this->assertStringContainsString('tidak tersedia', $this->failureMessage($order));
    }

    public function test_digital_payment_waiting_for_confirmation(): void
    {
        Http::fake();
        $order = $this->makeOrder($this->kasir, ['status' => 'pending']);
        \App\Models\Transaction::create([
            'order_id' => $order->id, 'midtrans_order_id' => 'tes-1', 'status' => 'pending', 'amount' => 10000,
        ]);
        Sanctum::actingAs($this->kasir);

        $this->assertStringContainsString('sedang dikonfirmasi', $this->failureMessage($order));
        Http::assertNothingSent();
    }

    public function test_daily_limits_count_only_delivered_receipts_and_reset_next_day(): void
    {
        $this->travelTo('2027-01-05 16:59:00'); // 23.59 WIB
        config(['services.fonnte.daily_limit_per_order' => 2, 'services.fonnte.daily_limit_per_store' => 3]);
        Http::fake(['api.fonnte.com/*' => Http::sequence()
            ->push(['status' => false])->whenEmpty(Http::response(['status' => true]))]);
        [$first, $second, $third] = [$this->makeOrder($this->kasir), $this->makeOrder($this->kasir), $this->makeOrder($this->kasir)];
        Sanctum::actingAs($this->kasir);

        $this->failureMessage($first); // ditolak, tidak dihitung
        $this->postJson("/api/orders/{$first->id}/receipt")->assertOk();
        $this->postJson("/api/orders/{$first->id}/receipt")->assertOk();
        $this->assertStringContainsString('beberapa kali', $this->failureMessage($first));

        // Kiriman otomatis ikut dihitung dan ikut berhenti, tanpa retry
        (new \App\Jobs\SendWhatsAppReceipt($second->id))->handle(app(\App\Services\WhatsAppService::class));
        (new \App\Jobs\SendWhatsAppReceipt($third->id))->handle(app(\App\Services\WhatsAppService::class));
        Http::assertSentCount(4);
        $this->assertStringContainsString('sudah habis', $this->failureMessage($third));

        // Toko lain punya jatah sendiri
        $other = $this->makeKasir('Toko B');
        Sanctum::actingAs($other);
        $this->postJson('/api/orders/' . $this->makeOrder($other)->id . '/receipt')->assertOk();

        $this->travelTo('2027-01-05 17:01:00'); // 00.01 WIB, tanggal UTC belum berganti
        Sanctum::actingAs($this->kasir);
        $this->postJson("/api/orders/{$third->id}/receipt")->assertOk();
    }

    public function test_cache_failure_after_delivery_still_counts_as_sent(): void
    {
        Http::fake(['api.fonnte.com/*' => Http::response(['status' => true])]);
        \Illuminate\Support\Facades\RateLimiter::swap(new class(app('cache')->store()) extends \Illuminate\Cache\RateLimiter {
            public function hit($key, $decaySeconds = 60)
            {
                throw new \RuntimeException('cache mati');
            }
        });
        $order = $this->makeOrder($this->kasir);

        (new \App\Jobs\SendWhatsAppReceipt($order->id))->handle(app(\App\Services\WhatsAppService::class));
        Http::assertSentCount(1);
    }

    public function test_rejected_message_is_reported_as_failed(): void
    {
        // Fonnte membalas HTTP 200 walau pesannya ditolak
        Http::fake(['api.fonnte.com/*' => Http::response(['status' => false, 'reason' => 'invalid target'])]);
        $order = $this->makeOrder($this->kasir);
        Sanctum::actingAs($this->kasir);

        $this->postJson("/api/orders/{$order->id}/receipt")->assertStatus(422)
            ->assertJsonMissing(['message' => 'Struk terkirim ke WhatsApp pelanggan.']);
    }
}
