<?php

namespace App\Models;

use App\Scopes\TenantScope;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

/**
 * Model Order, mewakili satu transaksi penjualan (keranjang yang sudah jadi).
 *
 * Tabel: `orders`. Global scope TenantScope aktif. Terhubung ke shift
 * (sesi kasir), customer (CRM ringan via nomor HP) dan transaction
 * (pembayaran). Nomor order dibuat unik global via generateOrderNumber().
 * Order hasil sync kasir offline: source = offline, client_uuid terisi.
 * Casts: subtotal, tax, total → decimal:2.
 */
class Order extends Model
{
    use HasFactory;

    protected $fillable = [
        'tenant_id',
        'user_id',
        'customer_id',
        'shift_id',
        'order_number',
        'status',
        'subtotal',
        'discount',
        'tax',
        'total',
        'notes',
        'customer_phone',
        // Kolom sinkronisasi offline (POST /api/sync/orders)
        'client_uuid',
        'source',
        'device_created_at',
        'sync_flags',
        // Void pesanan lunas (POST /api/orders/{id}/void)
        'void_reason',
        'voided_by',
        'voided_at',
    ];

    /**
     * Cast atribut model, dipanggil otomatis oleh Eloquent.
     */
    protected function casts(): array
    {
        return [
            'subtotal' => 'decimal:2',
            'discount' => 'decimal:2',
            'tax'      => 'decimal:2',
            'total'    => 'decimal:2',
            'device_created_at' => 'datetime',
            'sync_flags'        => 'array',
            'voided_at'         => 'datetime',
        ];
    }

    /**
     * Daftarkan TenantScope secara global, dipanggil otomatis oleh Eloquent.
     */
    protected static function booted(): void
    {
        static::addGlobalScope(new TenantScope());
    }

    // ===== RELASI =====

    /**
     * Relasi: order ini milik satu tenant.
     */
    public function tenant(): \Illuminate\Database\Eloquent\Relations\BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }

    /**
     * Relasi: order ini terkait satu customer (bisa null kalau anonim).
     */
    public function customer(): \Illuminate\Database\Eloquent\Relations\BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    /**
     * Relasi: user yang melakukan void (null = tidak di-void).
     */
    public function voidedBy(): \Illuminate\Database\Eloquent\Relations\BelongsTo
    {
        return $this->belongsTo(User::class, 'voided_by');
    }

    /**
     * Relasi: shift tempat order dibuat (null = tanpa shift).
     */
    public function shift(): \Illuminate\Database\Eloquent\Relations\BelongsTo
    {
        return $this->belongsTo(Shift::class);
    }

    /**
     * Relasi: order dibuat oleh satu user (kasir yang melayani).
     */
    public function user(): \Illuminate\Database\Eloquent\Relations\BelongsTo
    {
        // Tanpa TenantScope: kasir yang sudah pindah toko tetap tampil di riwayat toko lama
        return $this->belongsTo(User::class)->withoutGlobalScope(TenantScope::class);
    }

    /**
     * Relasi: satu order punya banyak baris item.
     */
    public function items(): \Illuminate\Database\Eloquent\Relations\HasMany
    {
        return $this->hasMany(OrderItem::class);
    }

    /**
     * Relasi: pembayaran yang mewakili order ini (lihat Transaction::representative).
     */
    public function transaction(): \Illuminate\Database\Eloquent\Relations\HasOne
    {
        return $this->hasOne(Transaction::class)->representative();
    }

    /**
     * Relasi: semua percobaan pembayaran order ini (untuk detail).
     */
    public function transactions(): \Illuminate\Database\Eloquent\Relations\HasMany
    {
        return $this->hasMany(Transaction::class)->orderBy('id');
    }

    /**
     * Relasi: cicilan kasbon untuk order ini.
     */
    public function debtPayments(): \Illuminate\Database\Eloquent\Relations\HasMany
    {
        return $this->hasMany(DebtPayment::class);
    }

    // ===== KASBON =====

    /** Penjualan kasbon yang berlaku (order yang di-void tidak ikut). */
    public function scopeKasbon($query): void
    {
        $query->where('orders.status', 'paid')
            ->whereHas('transaction', fn ($t) => $t->where('payment_method', 'kasbon'));
    }

    /** Yang utangnya belum lunas. */
    public function scopeOutstanding($query): void
    {
        $query->whereRaw('orders.total > (SELECT COALESCE(SUM(amount), 0) FROM debt_payments WHERE debt_payments.order_id = orders.id)');
    }

    /**
     * Muat cicilan sekaligus (tanpa N+1), hanya untuk order kasbon. Order biasa
     * tidak menyentuh tabel debt_payments.
     */
    public static function preloadDebtPayments(iterable $orders): void
    {
        (new \Illuminate\Database\Eloquent\Collection($orders))
            ->filter(fn (Order $o) => $o->transaction?->payment_method === 'kasbon')
            ->load('debtPayments');
    }

    /**
     * Total, sudah dibayar, dan sisa utang. Null kalau bukan kasbon.
     *
     * @param string|null $method Metode bayar transaksi order ini
     */
    public function kasbonSummary(?string $method): ?array
    {
        if ($method !== 'kasbon') {
            return null;
        }

        $paid = (float) $this->debtPayments->sum('amount');

        return [
            'total'     => (float) $this->total,
            'paid'      => $paid,
            'remaining' => $this->status === 'paid' ? (float) $this->total - $paid : 0.0,
        ];
    }

    // ===== HELPER =====

    /**
     * Syarat query: order lunas yang DIBAYAR dalam rentang UTC ini. Dipakai
     * bersama pendapatan (transactions.paid_at) supaya modal dan laba jatuh di
     * hari yang sama walau order dibuat sebelum tengah malam. whereExists: satu
     * order tetap dihitung sekali. Pakai: ->where(Order::settledIn($range))
     */
    public static function settledIn(array $range): \Closure
    {
        return fn ($q) => $q->where('orders.status', 'paid')->whereExists(
            fn ($t) => $t->selectRaw('1')->from('transactions')
                ->whereColumn('transactions.order_id', 'orders.id')
                ->where('transactions.status', 'settlement')
                ->whereBetween('transactions.paid_at', $range)
        );
    }

    /** Nama pembeli untuk tampilan. Tanpa nomor HP = pelanggan umum. */
    public function customerLabel(): string
    {
        return $this->customer?->name ?: ($this->customer_phone ?: 'Pelanggan umum');
    }

    /**
     * Generate nomor order unik global: ORD-{Ymd}-{urutan 4 digit}.
     * Contoh: ORD-20260818-0007
     */
    public static function generateOrderNumber(): string
    {
        // Format: ORD-YYYYMMDD-XXXXXX, X = 6 karakter acak Crockford base32
        // (tanpa I, L, O, U supaya tidak tertukar dengan 1/0 saat dibacakan).
        //
        // Dulu memakai count()+1 per hari: dua order yang dibuat bersamaan
        // (atau sync batch dari kasir offline) bisa mendapat nomor yang sama
        // lalu gagal di unique index. Acak 32^6 ≈ 1 miliar kombinasi per hari,
        // ditambah cek lintas tenant (withoutGlobalScopes) untuk jaga-jaga.
        // Nomor format lama tetap valid, tidak ada data yang diubah.
        $alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
        $date     = \App\Support\BusinessTime::now()->format('Ymd');

        do {
            $suffix = '';
            for ($i = 0; $i < 6; $i++) {
                $suffix .= $alphabet[random_int(0, 31)];
            }
            $number = 'ORD-' . $date . '-' . $suffix;
        } while (static::withoutGlobalScopes()->where('order_number', $number)->exists());

        return $number;
    }

    /**
     * Cek apakah order sudah berstatus paid (dibayar lunas).
     */
    public function isPaid(): bool
    {
        return $this->status === 'paid';
    }

    /**
     * Cek apakah order masih berstatus pending (belum dibayar).
     */
    public function isPending(): bool
    {
        return $this->status === 'pending';
    }
}
