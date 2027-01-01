<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class MediaCacheTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        config(['filesystems.disks.r2.key' => null]);
        Storage::fake('public');
    }

    public function test_gambar_dikirim_dengan_cache_jangka_panjang(): void
    {
        Storage::disk('public')->put('products/abc.png', 'isi');

        $cache = $this->get('/api/media/products/abc.png')->assertOk()->headers->get('Cache-Control');

        $this->assertStringContainsString('public', $cache);
        $this->assertStringContainsString('max-age=31536000', $cache);
        $this->assertStringContainsString('immutable', $cache);
    }

    public function test_gambar_yang_tidak_ada_tidak_di_cache(): void
    {
        $cache = $this->get('/api/media/products/tidak-ada.png')->assertNotFound()->headers->get('Cache-Control');

        $this->assertStringNotContainsString('immutable', (string) $cache);
    }
}
