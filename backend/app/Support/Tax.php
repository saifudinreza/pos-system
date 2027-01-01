<?php

namespace App\Support;

use App\Models\Tenant;

/** PPN per toko. Toko non-PKP bisa mematikannya (tenants.tax_enabled). */
class Tax
{
    public const RATE = 0.11;

    public static function rateFor(?Tenant $tenant): float
    {
        return ($tenant?->tax_enabled ?? true) ? self::RATE : 0.0;
    }

    /** Dibulatkan ke rupiah penuh, sama dengan hitungan di kasir. */
    public static function amount(float $base, float $rate): float
    {
        return round($base * $rate);
    }
}
