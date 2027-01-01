<?php

namespace Tests\Feature;

use App\Models\Order;
use App\Models\Shift;
use App\Models\Tenant;
use App\Models\Transaction;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Akun selain developer wajib punya toko, dan riwayat tetap utuh setelah akun pindah toko. */
class AccountStoreTest extends TestCase
{
    use RefreshDatabase;

    private function store(string $slug): Tenant
    {
        return Tenant::create(['name' => $slug, 'slug' => $slug]);
    }

    private function user(?Tenant $tenant, string $role): User
    {
        return User::factory()->create(['tenant_id' => $tenant?->id, 'role' => $role]
            + ($role === 'developer' ? ['email' => User::developerEmail()] : []));
    }

    public function test_developer_cannot_leave_an_account_without_a_store(): void
    {
        $store = $this->store('toko-a');
        $kasir = $this->user($store, 'kasir');
        $loose = $this->user(null, 'user');
        Sanctum::actingAs($this->user(null, 'developer'));

        $new = [
            'name' => 'Kasir', 'email' => 'baru@example.com', 'role' => 'kasir',
            'password' => 'password123', 'password_confirmation' => 'password123',
        ];
        $this->postJson('/api/users', $new)->assertStatus(422);
        $this->assertDatabaseMissing('users', ['email' => 'baru@example.com']);
        $this->postJson('/api/users', $new + ['tenant_id' => $store->id])->assertCreated();

        $this->putJson("/api/users/{$kasir->id}", ['tenant_id' => null])->assertStatus(422);
        $this->assertSame($store->id, $kasir->fresh()->tenant_id);
        $this->patchJson("/api/users/{$loose->id}/role", ['role' => 'admin'])->assertStatus(422);

        // Akun lama tanpa toko masih bisa diperbaiki
        $this->putJson("/api/users/{$loose->id}", ['name' => 'Nama Baru', 'role' => 'user'])->assertOk();
        $this->putJson("/api/users/{$loose->id}", ['tenant_id' => $store->id])->assertOk();
    }

    public function test_account_without_a_store_sees_no_store_data(): void
    {
        $this->user($this->store('toko-a'), 'admin');

        foreach (['admin', 'kasir', 'user'] as $role) {
            Sanctum::actingAs($this->user(null, $role));
            $this->getJson('/api/products')->assertForbidden();
            $this->getJson('/api/orders')->assertForbidden();
            $this->getJson('/api/me')->assertOk();
        }
    }

    public function test_history_survives_moving_the_cashier_to_another_store(): void
    {
        $old   = $this->store('toko-lama');
        $admin = $this->user($old, 'admin');
        $kasir = $this->user($old, 'kasir');
        $shift = Shift::create([
            'tenant_id' => $old->id, 'user_id' => $kasir->id, 'shift_number' => 1, 'shift_name' => 'Pagi',
            'status' => 'open', 'opened_at' => now(), 'opening_balance' => 0,
        ]);
        $order = Order::create([
            'tenant_id' => $old->id, 'user_id' => $kasir->id, 'shift_id' => $shift->id, 'order_number' => 'ORD-TES',
            'status' => 'paid', 'subtotal' => 10000, 'tax' => 0, 'total' => 10000,
        ]);
        $trx = Transaction::create([
            'order_id' => $order->id, 'midtrans_order_id' => 'tes-1', 'payment_method' => 'cash',
            'status' => 'settlement', 'amount' => 10000, 'paid_at' => now(),
        ]);
        $kasir->update(['tenant_id' => $this->store('toko-baru')->id]);

        Sanctum::actingAs($admin);
        $this->getJson('/api/orders')->assertOk()->assertJsonPath('data.0.user.name', $kasir->name);
        foreach (["orders/{$order->id}", 'transactions', "transactions/{$trx->id}", 'shifts', 'shifts/current', "shifts/{$shift->id}/report"] as $path) {
            $this->assertStringContainsString($kasir->name, $this->getJson("/api/{$path}")->assertOk()->getContent(), $path);
        }

        // Akunnya sendiri tetap tidak bisa dibuka toko lama
        $this->getJson("/api/users/{$kasir->id}")->assertNotFound();
    }
}
