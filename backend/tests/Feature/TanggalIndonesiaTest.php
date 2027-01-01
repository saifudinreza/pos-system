<?php

namespace Tests\Feature;

use Illuminate\Support\Carbon;
use Tests\TestCase;

/** Nama bulan bahasa Indonesia (#138), dan pengecualian untuk field yang di-parse frontend. */
class TanggalIndonesiaTest extends TestCase
{
    public function test_wib_menulis_nama_bulan_bahasa_indonesia(): void
    {
        $singkat = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
        $panjang = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

        foreach ($singkat as $i => $nama) {
            $tanggal = Carbon::create(2026, $i + 1, 15, 3)->wib();

            $this->assertSame("15 {$nama} 2026 10:00", $tanggal->format('d M Y H:i'));
            $this->assertSame("15 {$panjang[$i]} 2026", $tanggal->format('d F Y'));
            $this->assertSame(sprintf('2026-%02d-15', $i + 1), $tanggal->toDateString());
        }
    }

    public function test_field_yang_diparse_frontend_tetap_bahasa_inggris(): void
    {
        $tanggal = Carbon::parse('2026-12-04 19:30', 'UTC');

        $this->assertSame('05 Dec 2026 02:30', $tanggal->wibUntukParse()->format('d M Y H:i'));
        $this->assertSame('05 Des 2026 02:30', $tanggal->wib()->format('d M Y H:i'));
    }
}
