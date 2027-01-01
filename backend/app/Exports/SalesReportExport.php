<?php

namespace App\Exports;

use App\Exports\Concerns\BindsTextNotFormulas;
use Maatwebsite\Excel\Concerns\FromCollection;
use Maatwebsite\Excel\Concerns\WithCustomValueBinder;
use PhpOffice\PhpSpreadsheet\Cell\DefaultValueBinder;
use Maatwebsite\Excel\Concerns\WithHeadings;
use Maatwebsite\Excel\Concerns\WithTitle;
use Maatwebsite\Excel\Concerns\WithStyles;
use PhpOffice\PhpSpreadsheet\Worksheet\Worksheet;

/**
 * Export Excel laporan penjualan, dipakai ReportController::downloadSales().
 *
 * Berisi per-transaksi: no, nomor order, customer, metode bayar, amount,
 * COGS, laba & margin, plus blok RINGKASAN (total revenue/COGS/laba/margin)
 * di bawah data. Implements: FromCollection, WithHeadings, WithTitle,
 * WithStyles.
 */
class SalesReportExport extends DefaultValueBinder implements FromCollection, WithHeadings, WithTitle, WithStyles, WithCustomValueBinder
{
    use BindsTextNotFormulas;

    /**
     * @param \Illuminate\Support\Collection $transactions data transaksi (sudah di-enrich
     *        dengan cogs/profit/margin oleh ReportController)
     * @param string $dateFrom tanggal awal periode (untuk judul sheet)
     * @param string $dateTo   tanggal akhir periode (untuk judul sheet)
     * @param array  $summary  ringkasan total revenue/cogs/gross_profit/profit_margin
     */
    public function __construct(
        private $transactions,
        private string $dateFrom,
        private string $dateTo,
        private array $summary = []
    ) {}

    /**
     * Bangun baris-baris data yang akan diexport ke Excel
     * (baris transaksi + baris ringkasan di bawahnya).
     */
    public function collection()
    {
        // Data transaksi: satu baris per pembayaran
        $rows = $this->transactions->map(fn($transaction, $i) => [
            'no'             => $i + 1,
            'order_number'   => $transaction->order->order_number,
            'customer'       => $transaction->order->customerLabel(),
            'payment_method' => $transaction->payment_method ?? '-',
            'amount'         => $transaction->amount,
            'tax'            => $transaction->order->tax,
            'cogs'           => $transaction->cogs,
            'profit'         => $transaction->profit,
            'margin'         => $transaction->margin . '%',
            'paid_at'        => $transaction->paid_at->wib()->format('d M Y H:i'),
            'discount'       => $transaction->order->discount,
        ])->values();

        // Baris ringkasan di bawah data transaksi
        $summary = $this->summary;
        $rows->push([null]);
        $rows->push(['RINGKASAN', null, null, null, null, null, null, null, null]);
        $rows->push(['Pendapatan (tanpa PPN)', null, null, null, $summary['total_revenue'] ?? 0, null, null, null, null]);
        $rows->push(['PPN dipungut', null, null, null, $summary['total_tax'] ?? 0, null, null, null, null]);
        $rows->push(['Diskon diberikan (sudah dipotong)', null, null, null, $summary['total_discount'] ?? 0, null, null, null, null]);
        $rows->push(['Total Modal', null, null, null, $summary['total_cogs'] ?? 0, null, null, null, null]);
        $rows->push(['Laba Kotor', null, null, null, $summary['gross_profit'] ?? 0, null, null, null, null]);
        $rows->push(['Margin', null, null, null, ($summary['profit_margin'] ?? 0) . '%', null, null, null, null]);

        return $rows;
    }

    /**
     * Header kolom di baris pertama Excel.
     */
    public function headings(): array
    {
        return ['No', 'Nomor Pesanan', 'Pelanggan', 'Metode Bayar', 'Total (Rp)', 'PPN (Rp)', 'Modal (Rp)', 'Laba (Rp)', 'Margin (%)', 'Tanggal', 'Diskon (Rp)'];
    }

    /**
     * Nama sheet di Excel.
     */
    public function title(): string
    {
        return 'Laporan ' . $this->dateFrom . ' - ' . $this->dateTo;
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