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
