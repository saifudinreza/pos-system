<?php

namespace App\Services;

use PhpOffice\PhpSpreadsheet\Reader\IReadFilter;
use PhpOffice\PhpSpreadsheet\Reader\Xlsx;
use PhpOffice\PhpSpreadsheet\RichText\RichText;
use RuntimeException;

/**
 * Pembaca file impor produk (xlsx/csv). Hanya membaca kolom template, tidak
 * pernah menghitung rumus, dan membatasi ukuran supaya memori server aman.
 * Pesan RuntimeException aman ditampilkan ke pengguna.
 */
class ProductSheetReader
{
    public const HEADINGS = ['Nama', 'SKU', 'Kategori', 'Harga Jual', 'Harga Modal', 'Stok', 'Minimal Stok'];

    public const MAX_ROWS = 1000;

    // Baris terjauh yang dipindai (baris kosong di antara data tetap boleh)
    private const MAX_SHEET_ROW = 5000;

    // xlsx adalah zip: file 2 MB bisa mengembang ratusan MB
    private const MAX_UNPACKED_BYTES = 5 * 1024 * 1024;

    private const COLUMNS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];

    /**
     * @return array<int, array<int, mixed>> [nomor baris di Excel => 7 nilai], tanpa judul & baris kosong
     */
    public static function read(string $path, string $extension): array
    {
        $rows = $extension === 'csv' ? self::csv($path) : self::xlsx($path);

        $header = array_map(fn ($v) => mb_strtolower(trim((string) $v)), $rows[1] ?? []);
        if ($header !== array_map('mb_strtolower', self::HEADINGS)) {
            throw new RuntimeException('Judul kolom tidak sesuai. Gunakan template: ' . implode(', ', self::HEADINGS) . '.');
        }
        unset($rows[1]);

        if (! $rows) {
            throw new RuntimeException('File belum berisi produk.');
        }
        if (count($rows) > self::MAX_ROWS) {
            throw new RuntimeException('Maksimal ' . self::MAX_ROWS . ' produk dalam satu file.');
        }

        return $rows;
    }

    private static function csv(string $path): array
    {
        $content = file_get_contents($path);
        if (! mb_check_encoding($content, 'UTF-8') || str_contains($content, "\0")) {
            throw new RuntimeException('File CSV tidak terbaca. Simpan sebagai "CSV UTF-8" atau pakai file xlsx.');
        }
        $content = preg_replace('/^\xEF\xBB\xBF/', '', $content);

        // Excel berbahasa Indonesia menyimpan CSV dengan titik koma
        $delimiter = str_contains(strtok($content, "\r\n") ?: '', ';') ? ';' : ',';

        $stream = fopen('php://temp', 'r+');
        fwrite($stream, $content);
        rewind($stream);

        $rows = [];
        for ($number = 1; ($line = fgetcsv($stream, null, $delimiter, '"', '')) !== false; $number++) {
            $values = array_pad(array_slice($line, 0, count(self::COLUMNS)), count(self::COLUMNS), null);
            if (self::isBlank($values)) {
                continue;
            }
            $rows[$number] = $values;
            // Judul + MAX_ROWS + 1 sudah cukup untuk tahu file kebanyakan baris
            if (count($rows) > self::MAX_ROWS + 1) {
                break;
            }
        }
        fclose($stream);

        return $rows;
    }

    private static function xlsx(string $path): array
    {
        $unreadable = 'File tidak bisa dibaca. Pastikan file xlsx atau csv yang benar.';

        $zip = new \ZipArchive();
        if ($zip->open($path) !== true) {
            throw new RuntimeException($unreadable);
        }
        $size = 0;
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $size += $zip->statIndex($i)['size'];
        }
        $zip->close();

        if ($size > self::MAX_UNPACKED_BYTES) {
            throw new RuntimeException('Isi file terlalu besar. Salin datanya ke template yang baru.');
        }

        $filter = new class(self::COLUMNS, self::MAX_SHEET_ROW) implements IReadFilter {
            public bool $overflow = false;

            public function __construct(private array $columns, private int $maxRow) {}

            public function readCell($columnAddress, $row, $worksheetName = ''): bool
            {
                if (! in_array($columnAddress, $this->columns, true)) {
                    return false;
                }
                $this->overflow = $this->overflow || $row > $this->maxRow;

                return $row <= $this->maxRow;
            }
        };

        try {
            $reader = new Xlsx();
            $reader->setReadDataOnly(true);
            $reader->setReadFilter($filter);
            $reader->setLoadSheetsOnly([$reader->listWorksheetNames($path)[0]]);
            $sheet = $reader->load($path)->getSheet(0);

            $rows = [];
            foreach ($sheet->getCellCollection()->getCoordinates() as $coordinate) {
                $cell  = $sheet->getCell($coordinate);
                $value = $cell->getValue(); // getValue, bukan getCalculatedValue
                $value = $value instanceof RichText ? $value->getPlainText() : $value;
                if ($cell->getDataType() === 'f') {
                    $value = '=' . ltrim((string) $value, '=');
                }

                $rows[$cell->getRow()] ??= array_fill(0, count(self::COLUMNS), null);
                $rows[$cell->getRow()][array_search($cell->getColumn(), self::COLUMNS, true)] = $value;
            }
        } catch (\Throwable $e) {
            throw new RuntimeException($unreadable, 0, $e);
        }

        if ($filter->overflow) {
            throw new RuntimeException('Data melewati baris ' . self::MAX_SHEET_ROW . '. Hapus baris kosong atau salin ke template baru.');
        }

        $rows = array_filter($rows, fn ($values) => ! self::isBlank($values));
        ksort($rows);

        return $rows;
    }

    private static function isBlank(array $values): bool
    {
        foreach ($values as $value) {
            if (trim((string) $value) !== '') {
                return false;
            }
        }

        return true;
    }
}
