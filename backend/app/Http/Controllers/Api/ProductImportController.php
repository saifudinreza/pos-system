<?php

namespace App\Http\Controllers\Api;

use App\Exports\ProductImportTemplate;
use App\Http\Controllers\Controller;
use App\Models\Category;
use App\Models\Product;
use App\Models\Tenant;
use App\Services\AuditLogService;
use App\Services\InventoryService;
use App\Services\ProductSheetReader;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Maatwebsite\Excel\Facades\Excel;
use RuntimeException;

/**
 * Impor produk dari Excel/CSV: semua baris masuk atau tidak sama sekali.
 * Berlaku untuk toko milik user yang login (isolasi lewat TenantScope).
 */
class ProductImportController extends Controller
{
    // GET /api/products/import/template
    public function template()
    {
        return Excel::download(new ProductImportTemplate(), 'template-produk.xlsx');
    }

    /**
     * POST /api/products/import
     *
     * @param Request $request Body: file (xlsx/csv, maks 2 MB), dry_run?
     * @return JsonResponse 200 pratinjau / 201 tersimpan / 422 file atau baris bermasalah
     */
    public function store(Request $request): JsonResponse
    {
        if ($request->user()->tenant_id === null) {
            return response()->json(['message' => 'Akun ini tidak punya toko, jadi tidak bisa mengimpor produk.'], 422);
        }

        $request->validate([
            'file'    => ['required', 'file', 'max:2048', 'extensions:xlsx,csv'],
            'dry_run' => ['nullable', 'boolean'],
        ], [
            'file.required'   => 'Pilih file yang akan diimpor.',
            'file.file'       => 'File tidak valid.',
            'file.uploaded'   => 'File gagal diunggah. Ukuran maksimal 2 MB.',
            'file.max'        => 'Ukuran file maksimal 2 MB.',
            'file.extensions' => 'File harus berformat .xlsx atau .csv.',
        ]);

        $file = $request->file('file');

        try {
            $rows = ProductSheetReader::read($file->getRealPath(), strtolower($file->getClientOriginalExtension()));
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        if ($request->boolean('dry_run')) {
            return response()->json([
                'message' => 'Pratinjau impor.',
                'data'    => $this->check($request, $rows),
            ]);
        }

        try {
            $result = DB::transaction(function () use ($request, $rows) {
                // Kunci baris toko: dua impor bersamaan tidak bisa sama-sama lolos batas paket
                Tenant::whereKey($request->user()->tenant_id)->lockForUpdate()->first();

                $result = $this->check($request, $rows);
                if (! $result['errors']) {
                    $this->save($request, $result);
                }

                return $result;
            });
        } catch (UniqueConstraintViolationException) {
            return response()->json([
                'message' => 'Ada SKU atau kategori yang baru saja ditambahkan orang lain. Periksa ulang file.',
            ], 422);
        }

        if ($result['errors']) {
            return response()->json([
                'message' => 'Impor dibatalkan karena ada baris bermasalah. Tidak ada produk yang disimpan.',
                'data'    => $result,
            ], 422);
        }

        AuditLogService::log('imported', 'product', null, null, ['count' => count($result['rows'])]);
        Cache::forget('products_all');

        return response()->json([
            'message' => count($result['rows']) . ' produk berhasil diimpor.',
            'data'    => ['imported' => count($result['rows'])],
        ], 201);
    }

    /**
     * Validasi semua baris terhadap isi file, data toko, dan batas paket.
     *
     * @return array{total:int, rows:array, errors:array, new_categories:array}
     */
    private function check(Request $request, array $sheet): array
    {
        $taken      = Product::pluck('sku')->mapWithKeys(fn ($sku) => [mb_strtolower($sku) => null])->all();
        $categories = Category::get(['id', 'name', 'slug']);
        $byName     = $categories->keyBy(fn ($c) => mb_strtolower($c->name));
        $bySlug     = $categories->pluck('name', 'slug')->all();
        $new        = [];
        $rows       = [];
        $errors     = [];

        foreach ($sheet as $number => $values) {
            $messages = [];
            $name     = $this->text($values[0], 'Nama', $messages);
            $sku      = $this->text($values[1], 'SKU', $messages);
            $category = $this->text($values[2], 'Kategori', $messages);
            $price = $this->number($values[3], 'Harga Jual', 9999999999, false, true, $messages);
            $cost  = $this->number($values[4], 'Harga Modal', 9999999999, false, false, $messages);
            $stock = $this->number($values[5], 'Stok', 1000000, true, true, $messages);
            $alert = $this->number($values[6], 'Minimal Stok', 1000000, true, false, $messages);

            if ($sku !== '') {
                $key = mb_strtolower($sku);
                if (array_key_exists($key, $taken)) {
                    $messages[] = $taken[$key] === null
                        ? "SKU {$sku} sudah dipakai produk di toko."
                        : "SKU {$sku} sama dengan baris {$taken[$key]}.";
                } else {
                    $taken[$key] = $number;
                }
            }

            $key = mb_strtolower($category);
            if ($category !== '' && ! $byName->has($key) && ! isset($new[$key])) {
                $slug = Str::slug($category);
                if ($slug === '') {
                    $messages[] = 'Kategori harus mengandung huruf atau angka.';
                } elseif (isset($bySlug[$slug])) {
                    $messages[] = "Kategori {$category} terlalu mirip dengan kategori {$bySlug[$slug]}.";
                } else {
                    $new[$key]     = $category;
                    $bySlug[$slug] = $category;
                }
            }

            if ($messages) {
                $errors[] = ['row' => $number, 'messages' => $messages];
            }

            $rows[] = [
                'row'         => $number,
                'name'        => $name,
                'sku'         => $sku,
                'category'    => $category,
                'price'       => $price,
                'cost'        => $cost,
                'stock'       => $stock,
                'stock_alert' => $alert ?? 5,
            ];
        }

        $plan = $this->getEffectivePlan($request->user());
        $this->checkLimit($plan, 'produk', Product::count(), count($rows), $this->productReadLimits($plan), $errors);
        $this->checkLimit($plan, 'kategori', $categories->count(), count($new), $this->categoryReadLimits($plan), $errors);

        return [
            'total'          => count($rows),
            'rows'           => $rows,
            'errors'         => $errors,
            'new_categories' => array_values($new),
        ];
    }

    private function checkLimit(string $plan, string $label, int $existing, int $adding, ?int $limit, array &$errors): void
    {
        if ($limit !== null && $adding > 0 && $existing + $adding > $limit) {
            $errors[] = ['row' => null, 'messages' => [
                'Paket ' . strtoupper($plan) . " hanya bisa menyimpan {$limit} {$label}. Sudah ada {$existing}, file ini menambah {$adding}.",
            ]];
        }
    }

    private function text(mixed $value, string $label, array &$messages): string
    {
        // Sel angka (mis. barcode) ditulis utuh, bukan notasi ilmiah
        $text = is_float($value) && floor($value) === $value
            ? number_format($value, 0, '', '')
            : trim((string) $value);

        if ($text === '') {
            $messages[] = "{$label} wajib diisi.";
        } elseif (str_starts_with($text, '=')) {
            $messages[] = "{$label} tidak boleh berupa rumus.";
        } elseif (mb_strlen($text) > 255) {
            $messages[] = "{$label} maksimal 255 karakter.";
        }

        return $text;
    }

    /**
     * Angka dari sel. Teks hanya diterima kalau berupa digit polos: "15.000"
     * ditolak, jangan sampai diam-diam terbaca 15.
     */
    private function number(mixed $value, string $label, int $max, bool $whole, bool $required, array &$messages): int|float|null
    {
        if (is_string($value)) {
            $value = trim($value);
            if (str_starts_with($value, '=')) {
                $messages[] = "{$label} tidak boleh berupa rumus.";

                return null;
            }
            if ($value !== '' && ! preg_match('/^-?\d+$/', $value)) {
                $messages[] = "{$label} \"{$value}\" tidak valid. Tulis angka saja tanpa titik, koma, atau Rp (contoh: 15000).";

                return null;
            }
            $value = $value === '' ? null : (float) $value;
        }

        if ($value === null) {
            if ($required) {
                $messages[] = "{$label} wajib diisi.";
            }

            return null;
        }

        if (! (is_int($value) || is_float($value)) || $value < 0 || $value > $max) {
            $messages[] = "{$label} harus angka antara 0 dan {$max}.";

            return null;
        }
        if ($whole && floor($value) != $value) {
            $messages[] = "{$label} harus bilangan bulat.";

            return null;
        }
        if (abs(round($value, 2) - $value) > 0.000001) {
            $messages[] = "{$label} maksimal 2 angka di belakang koma.";

            return null;
        }

        return floor($value) == $value ? (int) $value : (float) $value;
    }

    private function save(Request $request, array $result): void
    {
        $tenantId = $request->user()->tenant_id;

        $categoryIds = Category::get(['id', 'name'])
            ->mapWithKeys(fn ($c) => [mb_strtolower($c->name) => $c->id])
            ->all();
        foreach ($result['new_categories'] as $name) {
            $categoryIds[mb_strtolower($name)] = Category::create([
                'tenant_id' => $tenantId,
                'name'      => $name,
                'is_active' => true,
            ])->id;
        }

        foreach ($result['rows'] as $row) {
            $product = Product::create([
                'tenant_id'   => $tenantId,
                'category_id' => $categoryIds[mb_strtolower($row['category'])],
                'name'        => $row['name'],
                'sku'         => $row['sku'],
                'price'       => $row['price'],
                'cost'        => $row['cost'],
                'stock'       => $row['stock'],
                'stock_alert' => $row['stock_alert'],
                'is_active'   => true,
            ]);

            if ($row['stock'] > 0) {
                InventoryService::record(
                    $product->id,
                    $tenantId,
                    'restock',
                    $row['stock'],
                    0,
                    $row['stock'],
                    null,
                    null,
                    $request->user()->id,
                    'Stok awal (impor Excel)'
                );
            }
        }
    }
}
