<?php

namespace Tests\Feature;

use App\Exports\StockReportExport;
use App\Models\Category;
use App\Models\InventoryMovement;
use App\Models\Product;
use App\Models\Tenant;
use App\Models\User;
use App\Services\ProductSheetReader;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Laravel\Sanctum\Sanctum;
use Maatwebsite\Excel\Facades\Excel;
use PhpOffice\PhpSpreadsheet\IOFactory;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;
use Tests\TestCase;

class ProductImportTest extends TestCase
{
    use RefreshDatabase;

    private function actingAsRole(string $role = 'admin', string $store = 'Toko Impor', string $plan = 'free'): Tenant
    {
        $tenant = Tenant::firstOrCreate(['slug' => str()->slug($store)], ['name' => $store]);
        Sanctum::actingAs(User::factory()->create([
            'tenant_id' => $tenant->id, 'role' => $role, 'subscription_plan' => $plan,
        ]));

        return $tenant;
    }

    private function csv(array $rows, string $delimiter = ','): UploadedFile
    {
        $lines = [implode($delimiter, ProductSheetReader::HEADINGS)];
        foreach ($rows as $row) {
            $lines[] = implode($delimiter, $row);
        }

        return UploadedFile::fake()->createWithContent('produk.csv', implode("\r\n", $lines));
    }

    private function xlsx(array $rows): UploadedFile
    {
        $book = new Spreadsheet();
        $book->getActiveSheet()->fromArray([ProductSheetReader::HEADINGS, ...$rows], null, 'A1', true);
        $path = tempnam(sys_get_temp_dir(), 'imp');
        (new Xlsx($book))->setPreCalculateFormulas(false)->save($path);

        return new UploadedFile($path, 'produk.xlsx', null, null, true);
    }

    private function import(UploadedFile $file, bool $dryRun = false)
    {
        return $this->post('/api/products/import', ['file' => $file, 'dry_run' => $dryRun ? '1' : '0'], [
            'Accept' => 'application/json',
        ]);
    }

    private function makeProduct(Tenant $tenant, string $sku): void
    {
        $category = $tenant->categories()->firstOrCreate(['name' => 'Minuman']);
        $tenant->products()->create([
            'category_id' => $category->id, 'name' => 'Lama ' . $sku, 'sku' => $sku, 'price' => 1000, 'stock' => 1,
        ]);
    }

    public function test_import_creates_products_categories_and_stock_history(): void
    {
        $tenant = $this->actingAsRole('kasir');

        $this->import($this->xlsx([
            ['Kopi', 'K-1', 'Minuman', 15000, 9000, 10, 2],
            ['Teh', 8991234567890, 'minuman', 5000, null, 0, null],
        ]))->assertCreated()->assertJsonPath('data.imported', 2);

        $this->assertSame(1, Category::count());
        $tea = Product::where('sku', '8991234567890')->sole();
        $this->assertSame([$tenant->id, 5, null], [$tea->tenant_id, $tea->stock_alert, $tea->cost]);

        $movement = InventoryMovement::sole();
        $this->assertSame(['restock', 10, 0, 10], [
            $movement->type, $movement->quantity, $movement->before_stock, $movement->after_stock,
        ]);
    }

    public function test_one_bad_row_saves_nothing_and_reports_excel_row_numbers(): void
    {
        $this->actingAsRole();
        $file = fn () => $this->csv([
            ['Kopi', 'K-1', 'Minuman', '15000', '', '10', ''],
            ['', '', '', '', '', '', ''],
            ['Teh', 'T-1', 'Minuman', '15.000', '', '-1', ''],
            ['=1+1', 'k-1', 'Minuman', '5000', '', '1.5', ''],
        ], ';');

        $response = $this->import($file())->assertStatus(422);

        $this->assertSame([4, 5], array_column($response->json('data.errors'), 'row'));
        $errors = json_encode($response->json('data.errors'));
        $this->assertStringContainsString('15.000', $errors);
        $this->assertStringContainsString('rumus', $errors);
        $this->assertStringContainsString('sama dengan baris 2', $errors);
        $this->assertSame(0, Product::count() + Category::count());

        $this->import($file(), true)->assertOk()->assertJsonPath('data.total', 3);
    }

    public function test_xlsx_formula_is_rejected_not_evaluated(): void
    {
        $this->actingAsRole();

        $this->import($this->xlsx([['Kopi', 'K-1', 'Minuman', '=1000*15', null, 1, null]]))
            ->assertStatus(422)
            ->assertJsonPath('data.errors.0.messages.0', 'Harga Jual tidak boleh berupa rumus.');
    }

    public function test_sku_is_unique_per_store_only(): void
    {
        $this->makeProduct($this->actingAsRole(), 'SKU-1');
        $row = [['Baru', 'sku-1', 'Minuman', '1000', '', '1', '']];

        $this->import($this->csv($row))->assertStatus(422);

        $other = $this->actingAsRole('admin', 'Toko Lain');
        $this->import($this->csv($row))->assertCreated();
        $this->assertSame($other->id, Product::sole()->tenant_id);
    }

    public function test_dry_run_saves_nothing(): void
    {
        $this->actingAsRole();

        $this->import($this->csv([['Kopi', 'K-1', 'Minuman', '15000', '', '10', '']]), true)
            ->assertOk()
            ->assertJsonPath('data.errors', [])
            ->assertJsonPath('data.new_categories', ['Minuman']);

        $this->assertSame(0, Product::count() + Category::count() + InventoryMovement::count());
    }

    public function test_free_plan_limit_counts_existing_products_and_pro_is_unlimited(): void
    {
        $tenant = $this->actingAsRole();
        for ($i = 1; $i <= 49; $i++) {
            $this->makeProduct($tenant, "L-{$i}");
        }
        $rows = [['A', 'A-1', 'Minuman', '1', '', '1', ''], ['B', 'B-1', 'Minuman', '1', '', '1', '']];

        $this->import($this->csv($rows))->assertStatus(422)->assertJsonPath('data.errors.0.row', null);
        $this->assertSame(49, Product::count());

        $this->actingAsRole('admin', 'Toko Impor', 'pro');
        $this->import($this->csv($rows))->assertCreated();
    }

    public function test_free_plan_category_limit(): void
    {
        $this->actingAsRole();
        $rows = [];
        for ($i = 1; $i <= 16; $i++) {
            $rows[] = ["P{$i}", "S-{$i}", "Kategori {$i}", '1', '', '1', ''];
        }

        $this->import($this->csv($rows))->assertStatus(422);
        $this->assertSame(0, Category::count());
    }

    public function test_bad_files_are_rejected_with_a_message(): void
    {
        $this->actingAsRole();
        $files = [
            UploadedFile::fake()->createWithContent('produk.pdf', 'x'),
            UploadedFile::fake()->createWithContent('produk.xlsx', 'bukan zip'),
            UploadedFile::fake()->createWithContent('produk.csv', "Nama,Harga\nKopi,1"),
            $this->csv([]),
            $this->csv(array_fill(0, 1001, ['A', 'A', 'A', '1', '', '1', ''])),
            $this->csv([])->size(3000),
        ];

        foreach ($files as $file) {
            $this->import($file)->assertStatus(422)->assertJsonStructure(['message']);
        }

        // File kecil yang mengembang besar setelah dibuka. Isi besar ditambahkan
        // langsung ke zip: lewat PhpSpreadsheet memakan puluhan MB memori tes.
        $bomb = $this->xlsx([['Kopi', 'A', 'A', '1', '', '1', '']]);
        $zip  = new \ZipArchive();
        $zip->open($bomb->getRealPath());
        $zip->addFromString('xl/media/besar.bin', str_repeat('a', 5 * 1024 * 1024 + 1));
        $zip->close();
        $this->assertLessThan(2 * 1024 * 1024, filesize($bomb->getRealPath()));
        $this->import($bomb)->assertStatus(422)
            ->assertJsonPath('message', 'Isi file terlalu besar. Salin datanya ke template yang baru.');
        $this->assertSame(0, Product::count());
    }

    public function test_roles_and_developer_without_store(): void
    {
        $this->actingAsRole('user');
        $this->import($this->csv([]))->assertForbidden();

        Sanctum::actingAs(User::factory()->create([
            'tenant_id' => null, 'role' => 'developer', 'email' => config('kasirai.developer_email'),
        ]));
        $this->import($this->csv([]))->assertStatus(422)
            ->assertJsonPath('message', 'Akun ini tidak punya toko, jadi tidak bisa mengimpor produk.');
    }

    public function test_template_downloads_with_expected_headings(): void
    {
        $this->actingAsRole('kasir');

        $response = $this->get('/api/products/import/template')->assertOk();
        $sheet = IOFactory::load($response->baseResponse->getFile()->getPathname())->getActiveSheet();

        $this->assertSame(ProductSheetReader::HEADINGS, $sheet->rangeToArray('A1:G1')[0]);
    }

    public function test_exports_write_formula_like_names_as_text(): void
    {
        $tenant   = $this->actingAsRole();
        $category = $tenant->categories()->create(['name' => 'Umum']);
        $tenant->products()->create([
            'category_id' => $category->id, 'name' => '=1+1', 'sku' => 'X', 'price' => 1, 'stock' => 1,
        ]);

        $path = tempnam(sys_get_temp_dir(), 'exp');
        file_put_contents($path, Excel::raw(new StockReportExport(Product::with('category')->get()), \Maatwebsite\Excel\Excel::XLSX));
        $cell = IOFactory::createReader('Xlsx')->load($path)->getActiveSheet()->getCell('C2');

        $this->assertSame(['=1+1', 's'], [$cell->getValue(), $cell->getDataType()]);
    }
}
