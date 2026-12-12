<?php

namespace App\Services;

use RuntimeException;

/**
 * Dilempar OfflineOrderSyncService saat satu order offline tidak bisa disimpan
 * sama sekali (mis. produk tidak ada / milik toko lain). DB transaction order
 * itu di-rollback, order lain dalam batch tetap diproses.
 */
class RejectedOrderException extends RuntimeException
{
}
