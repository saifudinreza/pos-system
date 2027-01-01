<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Product;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class ProductValidationTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Category $category;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create(['name' => 'Toko Validasi', 'slug' => 'toko-validasi', 'is_active' => true]);
        Sanctum::actingAs(User::factory()->create(['tenant_id' => $this->tenant->id, 'role' => 'admin']));
        $this->category = Category::create(['tenant_id' => $this->tenant->id, 'name' => 'Minuman']);
    }

    private function payload(array $override = []): array
    {
        return array_merge([
            'category_id' => $this->category->id,
            'name'        => 'Es Teh',
            'sku'         => 'EST-001',
            'price'       => 5000,
            'stock'       => 10,
        ], $override);
    }

    public function test_empty_or_negative_fields_are_rejected_in_indonesian(): void
    {
        $cases = [
            ['price', '', 'Harga wajib diisi.'],
            ['stock', '', 'Stok wajib diisi.'],
            ['price', -1, 'Harga tidak boleh negatif.'],
            ['stock', -1, 'Stok tidak boleh negatif.'],
            ['category_id', '', 'Kategori wajib diisi.'],
        ];

        foreach ($cases as [$field, $value, $message]) {
            $this->postJson('/api/products', $this->payload([$field => $value]))
                ->assertStatus(422)
                ->assertJsonPath("errors.{$field}.0", $message);
        }

        $this->assertSame(0, Product::count());
    }

    public function test_update_with_emptied_price_is_rejected_in_indonesian(): void
    {
        $product = Product::create($this->payload(['tenant_id' => $this->tenant->id]));

        $this->putJson("/api/products/{$product->id}", ['price' => ''])
            ->assertStatus(422)
            ->assertJsonPath('errors.price.0', 'Harga wajib diisi.');
    }

    public function test_category_messages_are_in_indonesian(): void
    {
        $this->postJson('/api/categories', ['name' => ''])
            ->assertStatus(422)
            ->assertJsonPath('errors.name.0', 'Nama kategori wajib diisi.');

        $this->postJson('/api/categories', ['name' => 'Minuman'])
            ->assertStatus(422)
            ->assertJsonPath('errors.name.0', 'Nama kategori sudah dipakai.');
    }
}
