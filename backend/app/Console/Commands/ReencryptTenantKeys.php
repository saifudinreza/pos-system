<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Encryption\Encrypter;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;

/**
 * Enkripsi ulang tenants.midtrans_server_key dengan APP_KEY yang berlaku sekarang.
 *
 * Dipakai saat mengganti APP_KEY: kunci lama ditaruh di APP_PREVIOUS_KEYS supaya
 * data lama tetap terbaca, lalu command ini menulis ulang dengan kunci baru.
 * Aman dijalankan berkali-kali: baris yang sudah memakai kunci baru dilewati,
 * baris yang tidak bisa dibaca kunci mana pun TIDAK diubah.
 * Dijalankan otomatis oleh entrypoint.sh selama APP_PREVIOUS_KEYS terisi.
 */
class ReencryptTenantKeys extends Command
{
    protected $signature = 'tenants:reencrypt-keys {--dry-run : Hanya hitung, tidak mengubah data}';

    protected $description = 'Enkripsi ulang server key Midtrans tenant dengan APP_KEY terbaru';

    public function handle(): int
    {
        $current = $this->currentEncrypter();
        $done = $skipped = $failed = 0;

        // Lewat query builder, bukan model Tenant: butuh ciphertext mentahnya
        $rows = DB::table('tenants')->whereNotNull('midtrans_server_key')
            ->orderBy('id')->get(['id', 'midtrans_server_key']);

        foreach ($rows as $row) {
            if ($this->readableBy($current, $row->midtrans_server_key)) {
                $skipped++;
                continue;
            }

            try {
                // Crypt mencoba APP_KEY lalu semua APP_PREVIOUS_KEYS
                $plain = Crypt::decryptString($row->midtrans_server_key);
            } catch (DecryptException) {
                $failed++;
                $this->error("Tenant {$row->id}: tidak bisa dibaca dengan kunci mana pun, dilewati.");
                continue;
            }

            if (! $this->option('dry-run')) {
                // Syarat nilai lama: jangan menimpa key yang baru saja diganti tenant
                DB::table('tenants')->where('id', $row->id)
                    ->where('midtrans_server_key', $row->midtrans_server_key)
                    ->update(['midtrans_server_key' => $current->encryptString($plain)]);
            }
            $done++;
        }

        $label = $this->option('dry-run') ? 'Perlu dienkripsi ulang' : 'Dienkripsi ulang';
        $this->info("{$label}: {$done}, sudah memakai kunci baru: {$skipped}, gagal dibaca: {$failed}");

        return $failed > 0 ? self::FAILURE : self::SUCCESS;
    }

    /** Encrypter yang HANYA mengenal APP_KEY sekarang (tanpa kunci lama). */
    private function currentEncrypter(): Encrypter
    {
        $key = (string) config('app.key');
        if (str_starts_with($key, 'base64:')) {
            $key = base64_decode(substr($key, 7));
        }

        return new Encrypter($key, config('app.cipher'));
    }

    private function readableBy(Encrypter $encrypter, string $payload): bool
    {
        try {
            $encrypter->decryptString($payload);

            return true;
        } catch (DecryptException) {
            return false;
        }
    }
}
