<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Product;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Gambar pustaka (`art`) untuk produk & kategori: simpan, ganti, lepas foto, sync offline.
 */
class ProductArtTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $toko;
    private Category $kategori;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('public');
        Storage::fake('r2');
        $this->toko     = $this->toko('Warung A');
        $this->kategori = $this->toko->categories()->create(['name' => 'Makanan', 'is_active' => true]);
        Sanctum::actingAs(User::factory()->create(['tenant_id' => $this->toko->id, 'role' => 'admin']));
    }

    private function toko(string $name): Tenant
    {
        return Tenant::create(['name' => $name, 'slug' => Str::slug($name), 'is_active' => true]);
    }

    private function produk(array $attrs = [], ?Category $kategori = null): Product
    {
        $kategori ??= $this->kategori;

        return Product::withoutGlobalScopes()->create(array_merge([
            'tenant_id' => $kategori->tenant_id, 'category_id' => $kategori->id, 'name' => 'Menu Spesial',
            'sku' => 'SKU-' . Str::random(6), 'price' => 5000, 'stock' => 10, 'stock_alert' => 2, 'is_active' => true,
        ], $attrs));
    }

    private function disk()
    {
        return Storage::disk(config('filesystems.disks.r2.key') ? 'r2' : 'public');
    }

    public function test_produk_baru_menyimpan_gambar_pustaka(): void
    {
        $this->postJson('/api/products', [
            'category_id' => $this->kategori->id, 'name' => 'Menu Spesial', 'sku' => 'MS-1',
            'price' => 5000, 'stock' => 3, 'art' => 'bakso',
        ])->assertCreated()->assertJsonPath('data.art', 'bakso')->assertJsonPath('data.image_url', null);
    }

    public function test_nama_gambar_tidak_boleh_berupa_path(): void
    {
        $produk = $this->produk();
        foreach (['../rahasia', 'https://contoh.test/a', 'A B', str_repeat('a', 41)] as $art) {
            $this->putJson("/api/products/{$produk->id}", ['art' => $art])->assertUnprocessable()->assertJsonValidationErrors('art');
            $this->putJson("/api/categories/{$this->kategori->id}", ['art' => $art])->assertUnprocessable()->assertJsonValidationErrors('art');
        }
    }

    public function test_memilih_pustaka_atau_otomatis_melepas_foto_lama(): void
    {
        foreach (['donat', null] as $art) {
            $this->disk()->put('products/lama.jpg', 'x');
            $produk = $this->produk(['image' => 'products/lama.jpg']);

            $this->putJson("/api/products/{$produk->id}", ['art' => $art])
                ->assertOk()->assertJsonPath('data.art', $art)->assertJsonPath('data.image_url', null);

            $this->assertNull($produk->fresh()->image);
            $this->disk()->assertMissing('products/lama.jpg');
        }
    }

    public function test_update_tanpa_field_art_tidak_menyentuh_foto_dan_pilihan(): void
    {
        $this->disk()->put('products/lama.jpg', 'x');
        $foto  = $this->produk(['image' => 'products/lama.jpg']);
        $pilih = $this->produk(['art' => 'donat']);

        $this->putJson("/api/products/{$foto->id}", ['is_active' => false])->assertOk();
        $this->putJson("/api/products/{$pilih->id}", ['price' => 9000])->assertOk()->assertJsonPath('data.art', 'donat');

        $this->assertSame('products/lama.jpg', $foto->fresh()->image);
        $this->disk()->assertExists('products/lama.jpg');
    }

    public function test_unggah_foto_menghapus_pilihan_pustaka(): void
    {
        $produk = $this->produk(['art' => 'donat']);
        // create() tanpa gambar asli butuh ekstensi GD; berkas PNG 1x1 cukup untuk validasi
        $png = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==');

        $this->post("/api/products/{$produk->id}", [
            '_method' => 'PUT', 'image' => UploadedFile::fake()->createWithContent('foto.png', $png),
        ], ['Accept' => 'application/json'])->assertOk()->assertJsonPath('data.art', null);

        $this->assertNotNull($produk->fresh()->image);
    }

    public function test_gambar_kategori_tersimpan_dan_ikut_sync_delta(): void
    {
        $produk = $this->produk();
        $this->travel(10)->minutes();
        $since = now()->toIso8601String();
        $this->travel(1)->minutes();

        $this->putJson("/api/categories/{$this->kategori->id}", ['art' => 'sate'])->assertOk()->assertJsonPath('data.art', 'sate');

        $this->getJson('/api/sync/catalog?since=' . urlencode($since))->assertOk()
            ->assertJsonPath('data.categories.0.art', 'sate')
            ->assertJsonPath('data.products.0.id', $produk->id)
            ->assertJsonPath('data.products.0.category.art', 'sate');
    }

    public function test_tidak_bisa_mengubah_gambar_toko_lain(): void
    {
        $lain     = $this->toko('Warung B');
        $kategori = Category::withoutGlobalScopes()->create(['tenant_id' => $lain->id, 'name' => 'Umum', 'is_active' => true]);
        $produk   = $this->produk(['art' => 'donat'], $kategori);

        $this->putJson("/api/products/{$produk->id}", ['art' => 'sate'])->assertNotFound();
        $this->putJson("/api/categories/{$kategori->id}", ['art' => 'sate'])->assertNotFound();
    }
}
