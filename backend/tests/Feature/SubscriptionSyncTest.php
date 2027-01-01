<?php

namespace Tests\Feature;

use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Midtrans\MT_Tests;
use Tests\Support\PhpInputStub;
use Tests\Support\StubsMidtrans;
use Tests\TestCase;

class SubscriptionSyncTest extends TestCase
{
    use RefreshDatabase, StubsMidtrans;

    private function makeTenant(string $name): Tenant
    {
        return Tenant::create(['name' => $name, 'slug' => str()->slug($name)]);
    }

    private function makeUser(Tenant $tenant, string $role, string $plan = 'free'): User
    {
        return User::factory()->create([
            'tenant_id'         => $tenant->id,
            'role'              => $role,
            'subscription_plan' => $plan,
        ]);
    }

    private function addCashier(User $admin): \Illuminate\Testing\TestResponse
    {
        \Laravel\Sanctum\Sanctum::actingAs($admin);

        return $this->postJson('/api/users', [
            'name' => 'Kasir Baru', 'email' => 'kasir@example.com', 'role' => 'kasir',
            'password' => 'password123', 'password_confirmation' => 'password123',
        ]);
    }

    // ── Kasir ditambahkan admin: paket ikut admin toko ──

    public static function plans(): array
    {
        return [['free'], ['pro'], ['enterprise']];
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('plans')]
    public function test_new_kasir_inherits_store_plan(string $plan): void
    {
        $this->makeUser($this->makeTenant('Toko Lain'), 'admin', $plan === 'free' ? 'pro' : 'free');
        $admin = $this->makeUser($this->makeTenant('Toko Uji'), 'admin', $plan);

        $this->addCashier($admin)->assertCreated();
        $this->assertDatabaseHas('users', [
            'email' => 'kasir@example.com', 'tenant_id' => $admin->tenant_id, 'subscription_plan' => $plan,
        ]);
    }

    public function test_registration_cannot_join_an_existing_store(): void
    {
        $tenant = $this->makeTenant('Toko Pro');
        $this->makeUser($tenant, 'admin', 'pro');

        $this->postJson('/api/register', [
            'name' => 'Orang Lain', 'email' => 'lain@example.com',
            'password' => 'password123', 'store_name' => 'Toko Pro',
        ])->assertStatus(422)->assertJsonValidationErrors('store_name');

        $this->assertDatabaseMissing('users', ['email' => 'lain@example.com']);
        $this->assertSame(1, $tenant->users()->count());
    }

    // ── Langganan hanya untuk admin toko ──

    public function test_only_admin_can_start_a_subscription(): void
    {
        $tenant = $this->makeTenant('Toko Langganan');
        foreach (['kasir', 'user', 'developer'] as $role) {
            \Laravel\Sanctum\Sanctum::actingAs($this->makeUser($tenant, $role));
            $this->postJson('/api/subscription/initiate', [
                'plan' => 'pro', 'billing_cycle' => 'monthly', 'name' => 'X',
            ])->assertForbidden();
        }
        $this->assertDatabaseCount('subscriptions', 0);

        // Admin lolos pengecekan peran, berhenti di validasi (tanpa memanggil Midtrans)
        \Laravel\Sanctum\Sanctum::actingAs($this->makeUser($tenant, 'admin'));
        $this->postJson('/api/subscription/initiate', [])->assertStatus(422);
    }

    public function test_two_subscription_requests_in_the_same_second_do_not_collide(): void
    {
        $this->freezeTime();
        \Laravel\Sanctum\Sanctum::actingAs($this->makeUser($this->makeTenant('Toko Cepat'), 'admin'));
        $body = ['plan' => 'pro', 'billing_cycle' => 'monthly', 'name' => 'X'];

        $ids = [$this->postJson('/api/subscription/initiate', $body)->assertCreated()->json('order_id'),
            $this->postJson('/api/subscription/initiate', $body)->assertCreated()->json('order_id')];

        $this->assertNotSame($ids[0], $ids[1]);
        $this->assertLessThanOrEqual(50, strlen($ids[0])); // batas panjang Midtrans
    }

    public function test_paid_subscription_upgrades_the_store_but_never_the_role(): void
    {
        $tenant = $this->makeTenant('Toko Langganan');
        $admin  = $this->makeUser($tenant, 'admin');
        $kasir  = $this->makeUser($tenant, 'kasir');
        // Tagihan kasir dari sebelum aturan khusus admin
        \App\Models\Subscription::create([
            'user_id' => $kasir->id, 'plan' => 'pro', 'billing_cycle' => 'monthly', 'amount' => 129000,
            'status' => 'pending', 'midtrans_order_id' => 'SUB-PRO-TES',
        ]);

        MT_Tests::$stubHttpResponse = json_encode([
            'status_code' => '200', 'order_id' => 'SUB-PRO-TES', 'transaction_id' => 'trx-tes',
            'transaction_status' => 'settlement', 'payment_type' => 'qris', 'fraud_status' => 'accept',
        ]);
        $body = json_encode(['order_id' => 'SUB-PRO-TES', 'transaction_id' => 'trx-tes']);
        PhpInputStub::with($body, fn () => $this->postJson('/api/webhook/midtrans-subscription', json_decode($body, true)))
            ->assertOk();

        $this->assertSame(['kasir', 'pro'], [$kasir->fresh()->role, $kasir->fresh()->subscription_plan]);
        $this->assertSame(['admin', 'pro'], [$admin->fresh()->role, $admin->fresh()->subscription_plan]);
    }

    // ── New tenant: admin gets free plan ──

    public function test_new_admin_gets_free_plan_by_default(): void
    {
        $response = $this->postJson('/api/register', [
            'name'       => 'Admin Baru',
            'email'      => 'admin@example.com',
            'password'   => 'password123',
            'store_name' => 'Toko Baru',
        ]);

        $response->assertStatus(201);
        $this->assertDatabaseHas('users', [
            'email'             => 'admin@example.com',
            'subscription_plan' => 'free',
        ]);
    }
}
