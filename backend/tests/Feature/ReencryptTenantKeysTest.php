<?php

namespace Tests\Feature;

use App\Models\Tenant;
use Illuminate\Encryption\Encrypter;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/** Penggantian APP_KEY: server key Midtrans tenant harus selamat. */
class ReencryptTenantKeysTest extends TestCase
{
    use RefreshDatabase;

    private const SECRET = 'server-key-uji';

    private function newKey(): string
    {
        return 'base64:'.base64_encode(Encrypter::generateKey('AES-256-CBC'));
    }

    /** Ganti kunci aplikasi di tengah test, seperti deploy dengan env baru. */
    private function useKeys(string $key, array $previous = []): void
    {
        config(['app.key' => $key, 'app.previous_keys' => $previous]);
        $this->app->forgetInstance('encrypter');
        Crypt::clearResolvedInstances();
        // Cast "encrypted" memakai Crypt kecuali encrypter khusus dipasang
        Tenant::encryptUsing(null);
    }

    private function tenant(string $slug): Tenant
    {
        return Tenant::create([
            'name' => $slug, 'slug' => $slug, 'is_active' => true,
            'midtrans_server_key' => self::SECRET,
        ]);
    }

    private function raw(Tenant $tenant): string
    {
        return DB::table('tenants')->where('id', $tenant->id)->value('midtrans_server_key');
    }

    public function test_key_tenant_terbaca_dengan_kunci_baru_saja_setelah_rotasi(): void
    {
        [$old, $new] = [$this->newKey(), $this->newKey()];
        $this->useKeys($old);
        $tenant = $this->tenant('toko-a');

        $this->useKeys($new, [$old]);
        $this->assertSame(self::SECRET, $tenant->fresh()->midtrans_server_key); // masa peralihan
        $this->artisan('tenants:reencrypt-keys')->assertSuccessful();

        $this->useKeys($new); // kunci lama dicabut
        $this->assertSame(self::SECRET, $tenant->fresh()->midtrans_server_key);

        $before = $this->raw($tenant);
        $this->artisan('tenants:reencrypt-keys')->assertSuccessful();
        $this->assertSame($before, $this->raw($tenant)); // jalan ulang tidak mengubah apa pun
    }

    public function test_dry_run_tidak_mengubah_data(): void
    {
        [$old, $new] = [$this->newKey(), $this->newKey()];
        $this->useKeys($old);
        $tenant = $this->tenant('toko-b');
        $before = $this->raw($tenant);

        $this->useKeys($new, [$old]);
        $this->artisan('tenants:reencrypt-keys --dry-run')->assertSuccessful();

        $this->assertSame($before, $this->raw($tenant));
    }

    public function test_data_yang_tidak_terbaca_tidak_ditimpa(): void
    {
        $this->useKeys($this->newKey());
        $tenant = $this->tenant('toko-c');
        $before = $this->raw($tenant);

        $this->useKeys($this->newKey()); // kunci lama lupa diisi
        $this->artisan('tenants:reencrypt-keys')->assertFailed();

        $this->assertSame($before, $this->raw($tenant));
    }
}
