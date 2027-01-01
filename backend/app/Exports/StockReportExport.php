<?php

namespace App\Exports;

use App\Exports\Concerns\BindsTextNotFormulas;
use Maatwebsite\Excel\Concerns\FromCollection;
use Maatwebsite\Excel\Concerns\WithCustomValueBinder;
use PhpOffice\PhpSpreadsheet\Cell\DefaultValueBinder;
use Maatwebsite\Excel\Concerns\WithHeadings;
use Maatwebsite\Excel\Concerns\WithStyles;
use PhpOffice\PhpSpreadsheet\Worksheet\Worksheet;

/**
 * Export Excel laporan stok, dipakai ReportController::downloadStock().
 *
 * Berisi satu baris per produk: no, SKU, nama, kategori, stok, alert dan
 * status (Stok Menipis / Normal). Implements: FromCollection, WithHeadings,
 * WithStyles.
 */
class StockReportExport extends DefaultValueBinder implements FromCollection, WithHeadings, WithStyles, WithCustomValueBinder
{
    use BindsTextNotFormulas;

    /**
     * @param \Illuminate\Support\Collection $products daftar produk yang akan diexport
     */
    public function __construct(private $products) {}

    /**
     * Bangun baris-baris data produk untuk Excel.
     */
    public function collection()
    {
        return $this->products->map(fn($product, $i) => [
            'no'          => $i + 1,
            'sku'         => $product->sku,
            'name'        => $product->name,
            'category'    => $product->category->name,
            'stock'       => $product->stock,
            'stock_alert' => $product->stock_alert,
            'cost'        => $product->cost,
            'stock_value' => $product->cost === null ? null : max(0, $product->stock) * (float) $product->cost,
            // Stok menipis kalau stok <= batas alert
            'status'      => $product->stock <= $product->stock_alert ? 'Stok Menipis' : 'Normal',
        ]);
    }

    /**
     * Header kolom di baris pertama Excel.
     */
    public function headings(): array
    {
        return ['No', 'SKU', 'Nama Produk', 'Kategori', 'Stok', 'Stok Minimum', 'Modal (Rp)', 'Nilai Stok (Rp)', 'Status'];
    }

    /**
     * Styling: baris pertama (header) di-bold.
     */
    public function styles(Worksheet $sheet): array
    {
        return [
            1 => ['font' => ['bold' => true]],
        ];
    }
}