<?php

namespace Tests\Feature;

use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class QrisManualTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config(['filesystems.disks.r2.key' => null]);
        Storage::fake('public');
    }

    private function member(Tenant $tenant, string $role): User
    {
        return User::factory()->create(['tenant_id' => $tenant->id, 'role' => $role]);
    }

    private function toko(string $slug): Tenant
    {
        return Tenant::create(['name' => $slug, 'slug' => $slug, 'is_active' => true]);
    }

    private function gambar(string $nama = 'qris.png'): UploadedFile
    {
        // PNG 1x1 asli, supaya tidak bergantung pada ekstensi GD
        return UploadedFile::fake()->createWithContent($nama, base64_decode(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpOIwAAAABJRU5ErkJggg=='
        ));
    }

    public function test_admin_unggah_qris_dan_kasir_toko_yang_sama_melihatnya(): void
    {
        $toko = $this->toko('warung-a');
        Sanctum::actingAs($this->member($toko, 'admin'));
        $this->postJson('/api/tenant/qris', ['image' => $this->gambar()])->assertOk();

        $path = $toko->fresh()->qris_image;
        Storage::disk('public')->assertExists($path);

        Sanctum::actingAs($this->member($toko, 'kasir'));
        $this->getJson('/api/me')->assertOk()
            ->assertJsonPath('data.qris_image_url', url('/api/media/' . $path));

        Sanctum::actingAs($this->member($this->toko('warung-b'), 'admin'));
        $this->getJson('/api/me')->assertJsonPath('data.qris_image_url', null);
    }

    public function test_ganti_dan_hapus_membersihkan_file_lama(): void
    {
        $toko = $this->toko('warung-a');
        Sanctum::actingAs($this->member($toko, 'admin'));

        $this->postJson('/api/tenant/qris', ['image' => $this->gambar()])->assertOk();
        $lama = $toko->fresh()->qris_image;
        $this->postJson('/api/tenant/qris', ['image' => $this->gambar('baru.png')])->assertOk();
        $baru = $toko->fresh()->qris_image;

        Storage::disk('public')->assertMissing($lama);
        Storage::disk('public')->assertExists($baru);

        // Request baru di dunia nyata memuat ulang user + tenant
        Sanctum::actingAs(User::where('tenant_id', $toko->id)->first());
        $this->deleteJson('/api/tenant/qris')->assertOk();
        Storage::disk('public')->assertMissing($baru);
        $this->assertNull($toko->fresh()->qris_image);
    }

    public function test_kasir_tidak_boleh_mengubah_qris(): void
    {
        $toko = $this->toko('warung-a');
        Sanctum::actingAs($this->member($toko, 'kasir'));

        $this->postJson('/api/tenant/qris', ['image' => $this->gambar()])->assertForbidden();
        $this->deleteJson('/api/tenant/qris')->assertForbidden();
        $this->assertNull($toko->fresh()->qris_image);
    }

    public function test_file_bukan_gambar_ditolak(): void
    {
        Sanctum::actingAs($this->member($this->toko('warung-a'), 'admin'));

        $this->postJson('/api/tenant/qris', ['image' => UploadedFile::fake()->create('qris.pdf', 10, 'application/pdf')])
            ->assertUnprocessable();
    }
}
