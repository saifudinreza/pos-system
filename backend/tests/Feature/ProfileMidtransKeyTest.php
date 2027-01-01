<?php

namespace Tests\Feature;

use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Form Profil tidak pernah menerima server key dari API, jadi mengirimnya kosong. */
class ProfileMidtransKeyTest extends TestCase
{
    use RefreshDatabase;

    public function test_saving_profile_without_server_key_keeps_the_saved_key(): void
    {
        $tenant = Tenant::create(['name' => 'Toko A', 'slug' => 'toko-a', 'midtrans_server_key' => 'kunci-uji']);
        Sanctum::actingAs(User::factory()->create(['tenant_id' => $tenant->id, 'role' => 'admin']));

        $this->putJson('/api/profile', ['midtrans_server_key' => '', 'tax_enabled' => false])->assertOk();
        $this->assertSame('kunci-uji', $tenant->fresh()->midtrans_server_key);

        $this->putJson('/api/profile', ['midtrans_server_key' => 'kunci-baru'])->assertOk();
        $this->assertSame('kunci-baru', $tenant->fresh()->midtrans_server_key);
    }
}
