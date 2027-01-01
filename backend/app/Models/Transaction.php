<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

/**
 * Model Transaction, merepresentasikan pembayaran untuk satu order.
 *
 * Tabel: `transactions`. Menyimpan data pembayaran Midtrans (snap token,
 * status, respons webhook mentah) maupun pembayaran tunai. Satu order
 * bisa punya beberapa transaksi (Order::transactions);
 * Order::transaction memilih satu yang mewakili (lihat scopeRepresentative).
 * Casts: amount → decimal:2, paid_at → datetime, midtrans_response → array
 * (JSON string di database otomatis jadi PHP array saat diakses).
 */
class Transaction extends Model
{
    use HasFactory;

    /** payment_type Midtrans yang punya nilai sendiri di enum payment_method. */
    private const MIDTRANS_METHODS = [
        'qris', 'bank_transfer', 'credit_card', 'gopay', 'ovo',
        'shopeepay', 'echannel', 'cstore', 'dana', 'akulaku', 'kredivo',
    ];

    /** Semua nilai payment_method yang dikenal. */
    public const METHODS = [...self::MIDTRANS_METHODS, 'cash', 'kasbon', 'other'];

    /** Semua nilai status transaksi. */
    public const STATUSES = ['pending', 'settlement', 'expire', 'cancel', 'deny'];

    /** Metode yang belum dikenal menjadi 'other', supaya notifikasi lunas tidak gagal disimpan. */
    public static function methodFromMidtrans(?string $type): ?string
    {
        return $type === null || in_array($type, self::MIDTRANS_METHODS, true) ? $type : 'other';
    }

    protected $fillable = [
        'order_id',
        'midtrans_order_id',
        'midtrans_transaction_id',
        'payment_method',
        'status',
        'amount',
        'snap_token',
        'paid_at',
        'midtrans_response',
    ];

    /**
     * Cast atribut model, dipanggil otomatis oleh Eloquent.
     */
    protected function casts(): array
    {
        return [
            'amount'             => 'decimal:2',
            'paid_at'            => 'datetime',
            // ↑ Otomatis convert ke Carbon datetime object
            // Bisa langsung: $transaction->paid_at->format('d M Y')
            'midtrans_response'  => 'array',
            // ↑ Otomatis convert JSON string ke PHP array saat diakses
            // Jadi tidak perlu json_decode() manual
        ];
    }

    // ===== RELASI =====

    /**
     * Relasi: transaksi ini milik satu order.
     * Akses: $transaction->order->order_number
     */
    public function order(): \Illuminate\Database\Eloquent\Relations\BelongsTo
    {
        return $this->belongsTo(Order::class);
        // ↑ Transaksi ini untuk order mana
    }

    // ===== SCOPE =====

    /**
     * Urutan "transaksi yang mewakili order": yang melunasi lebih dulu
     * (settlement paling awal), kalau belum ada yang lunas ambil yang terbaru.
     * Satu order bisa punya lebih dari satu, mis. Snap ditinggal lalu dibayar tunai.
     */
    public function scopeRepresentative($query): void
    {
        $query->orderByRaw("CASE WHEN transactions.status = 'settlement' THEN 0 ELSE 1 END")
            ->orderByRaw("CASE WHEN transactions.status = 'settlement' THEN transactions.paid_at END")
            ->orderByDesc('transactions.id');
    }

    // ===== HELPER =====

    /**
     * Cek apakah pembayaran sudah sukses (status settlement).
     * Dipakai di webhook handler untuk update stok dan status order.
     */
    public function isSettled(): bool
    {
        return $this->status === 'settlement';
        // ↑ Cek apakah pembayaran sudah sukses
    }
}
