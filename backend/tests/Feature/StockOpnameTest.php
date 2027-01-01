<?php

namespace Tests\Feature;

use App\Models\InventoryMovement;
use App\Models\Product;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class StockOpnameTest extends TestCase
{
    use RefreshDatabase;

    private function actingAsRole(Tenant $tenant, string $role = 'admin'): User
    {
        $user = User::factory()->create(['tenant_id' => $tenant->id, 'role' => $role]);
        Sanctum::actingAs($user);

        return $user;
    }

    private function makeProduct(Tenant $tenant, int $stock = 10): Product
    {
        $category = $tenant->categories()->create(['name' => 'Umum', 'is_active' => true]);

        return $tenant->products()->create([
            'category_id' => $category->id,
            'name'        => 'Kopi',
            'sku'         => 'KOPI-1',
            'price'       => 10000,
            'stock'       => $stock,
        ]);
    }

    private function tenant(string $name = 'Toko Opname'): Tenant
    {
        return Tenant::create(['name' => $name, 'slug' => str()->slug($name)]);
    }

    public static function differences(): array
    {
        return ['plus' => [14, 4], 'minus' => [7, 3], 'nol' => [10, 0]];
    }

    #[DataProvider('differences')]
    public function test_opname_records_difference(int $actual, int $quantity): void
    {
        $tenant  = $this->tenant();
        $product = $this->makeProduct($tenant);
        $this->actingAsRole($tenant, 'kasir');

        $this->postJson("/api/products/{$product->id}/opname", ['actual_stock' => $actual, 'note' => 'Hitung fisik'])
            ->assertOk()
            ->assertJsonPath('data.stock', $actual);

        $movement = InventoryMovement::sole();
        $this->assertSame(['adjust', $quantity, 10, $actual, 'Hitung fisik'], [
            $movement->type, $movement->quantity, $movement->before_stock, $movement->after_stock, $movement->note,
        ]);
    }

    public function test_opname_requires_note_and_non_negative_stock(): void
    {
        $tenant  = $this->tenant();
        $product = $this->makeProduct($tenant);
        $this->actingAsRole($tenant);

        $this->postJson("/api/products/{$product->id}/opname", ['actual_stock' => -1, 'note' => ''])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['actual_stock', 'note']);

        $this->assertSame(10, $product->fresh()->stock);
        $this->assertSame(0, InventoryMovement::count());
    }

    public function test_other_store_and_plain_user_are_rejected(): void
    {
        $tenant  = $this->tenant();
        $product = $this->makeProduct($tenant);
        $body    = ['actual_stock' => 1, 'note' => 'x'];

        $this->actingAsRole($this->tenant('Toko Lain'));
        $this->postJson("/api/products/{$product->id}/opname", $body)->assertNotFound();
        $this->postJson("/api/products/{$product->id}/restock", ['quantity' => 1])->assertNotFound();

        $this->actingAsRole($tenant, 'user');
        $this->postJson("/api/products/{$product->id}/opname", $body)->assertForbidden();

        $this->assertSame(10, Product::withoutGlobalScopes()->find($product->id)->stock);
    }

    public function test_editing_stock_in_product_form_is_recorded(): void
    {
        $tenant  = $this->tenant();
        $product = $this->makeProduct($tenant);
        $this->actingAsRole($tenant);

        $this->putJson("/api/products/{$product->id}", ['stock' => 6])->assertOk();

        $movement = InventoryMovement::sole();
        $this->assertSame(['adjust', 4, 10, 6], [
            $movement->type, $movement->quantity, $movement->before_stock, $movement->after_stock,
        ]);
    }

    public function test_edit_without_stock_keeps_newer_stock_and_records_nothing(): void
    {
        $tenant  = $this->tenant();
        $product = $this->makeProduct($tenant);
        $this->actingAsRole($tenant);

        // Terjual setelah form dibuka: form tidak mengirim stok yang tidak diubah
        $product->decreaseStock(2);
        $this->putJson("/api/products/{$product->id}", ['name' => 'Kopi Susu'])->assertOk();

        $this->assertSame(8, $product->fresh()->stock);
        $this->assertSame(0, InventoryMovement::count());
    }
}
