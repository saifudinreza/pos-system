<?php

namespace App\Support;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Waktu toko (WIB, config app.business_timezone). Database tetap menyimpan UTC;
 * kelas ini menerjemahkan "hari ini" versi toko menjadi rentang UTC untuk query.
 * Untuk menampilkan jam ke pengguna pakai macro: $tanggal->wib()->format(...).
 */
class BusinessTime
{
    public static function now(): Carbon
    {
        return Carbon::now(config('app.business_timezone'));
    }

    public static function today(): string
    {
        return self::now()->toDateString();
    }

    /** Rentang UTC untuk tanggal toko (Y-m-d), dari awal $from sampai akhir $to. */
    public static function range(string $from, string $to): array
    {
        $tz = config('app.business_timezone');

        foreach ([$from, $to] as $date) {
            if (! Carbon::hasFormat($date, 'Y-m-d')) {
                throw ValidationException::withMessages(['date' => 'Format tanggal harus YYYY-MM-DD.']);
            }
        }

        return [
            Carbon::parse($from, $tz)->startOfDay()->utc(),
            Carbon::parse($to, $tz)->endOfDay()->utc(),
        ];
    }

    /** Ekspresi SQL: tanggal toko dari kolom UTC. $column selalu dari kode, bukan input. */
    public static function dateSql(string $column): string
    {
        $minutes = self::now()->utcOffset();

        return DB::connection()->getDriverName() === 'sqlite'
            ? "DATE({$column}, '{$minutes} minutes')"
            : "DATE(DATE_ADD({$column}, INTERVAL {$minutes} MINUTE))";
    }
}
