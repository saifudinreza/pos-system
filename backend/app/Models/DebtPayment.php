<?php

namespace App\Models;

use App\Scopes\TenantScope;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Schema;

/**
 * Model DebtPayment, satu cicilan kasbon. Tidak bisa diubah atau dihapus.
 * Cicilan tunai menyimpan shift_id (menambah kas shift itu), non-tunai tidak.
 */
class DebtPayment extends Model
{
    protected $fillable = [
        'tenant_id',
        'customer_id',
        'order_id',
        'shift_id',
        'user_id',
        'amount',
        'method',
        'note',
        'client_key',
    ];

    protected function casts(): array
    {
        return ['amount' => 'decimal:2'];
    }

    protected static function booted(): void
    {
        static::addGlobalScope(new TenantScope());
    }

    /**
     * False kalau migrasi kasbon gagal: penjualan biasa dan tutup shift harus
     * tetap jalan tanpa tabel ini.
     */
    public static function available(): bool
    {
        return Schema::hasTable('debt_payments');
    }

    public function user(): \Illuminate\Database\Eloquent\Relations\BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
