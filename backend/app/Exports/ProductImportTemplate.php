<?php

namespace App\Exports;

use App\Services\ProductSheetReader;
use Maatwebsite\Excel\Concerns\FromArray;
use Maatwebsite\Excel\Concerns\ShouldAutoSize;
use Maatwebsite\Excel\Concerns\WithHeadings;
use Maatwebsite\Excel\Concerns\WithStyles;
use PhpOffice\PhpSpreadsheet\Worksheet\Worksheet;

/** Template impor produk: hanya baris judul, kolom SKU berformat teks. */
class ProductImportTemplate implements FromArray, WithHeadings, WithStyles, ShouldAutoSize
{
    public function array(): array
    {
        return [];
    }

    public function headings(): array
    {
        return ProductSheetReader::HEADINGS;
    }

    public function styles(Worksheet $sheet): array
    {
        // Teks supaya SKU seperti "00123" tidak kehilangan angka nol di depan
        $sheet->getStyle('B2:B' . (ProductSheetReader::MAX_ROWS + 1))->getNumberFormat()->setFormatCode('@');

        return [1 => ['font' => ['bold' => true]]];
    }
}
