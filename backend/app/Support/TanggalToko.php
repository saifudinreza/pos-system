<?php

namespace App\Support;

use Illuminate\Support\Carbon;

/**
 * Tanggal untuk ditampilkan: sama seperti Carbon, tapi format() menulis nama
 * bulan dalam bahasa Indonesia ("05 Des 2026"). Dipakai lewat $tanggal->wib().
 * Singkatannya disamakan dengan Intl "id-ID" di frontend (Agu, bukan Agt).
 */
class TanggalToko extends Carbon
{
    private const BULAN = [
        'January' => 'Januari', 'February' => 'Februari', 'March' => 'Maret', 'May' => 'Mei',
        'June' => 'Juni', 'July' => 'Juli', 'August' => 'Agustus', 'October' => 'Oktober',
        'December' => 'Desember', 'Aug' => 'Agu', 'Oct' => 'Okt', 'Dec' => 'Des',
    ];

    public function format(string $format): string
    {
        return strtr(parent::format($format), self::BULAN);
    }
}
