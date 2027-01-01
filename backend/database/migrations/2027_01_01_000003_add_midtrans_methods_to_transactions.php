<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

// Metode bayar Midtrans yang belum ada di enum membuat notifikasi lunas gagal
// disimpan. Nilai baru ditambahkan di AKHIR daftar, data lama tidak berubah.
return new class extends Migration
{
    private const OLD = ['qris', 'bank_transfer', 'credit_card', 'gopay', 'ovo', 'cash'];

    public function up(): void
    {
        Schema::table('transactions', function (Blueprint $table) {
            $table->enum('payment_method', [
                ...self::OLD, 'shopeepay', 'echannel', 'cstore', 'dana', 'akulaku', 'kredivo', 'other',
            ])->nullable()->change();
        });
    }

    public function down(): void
    {
        DB::table('transactions')->whereNotNull('payment_method')->whereNotIn('payment_method', self::OLD)
            ->update(['payment_method' => null]);

        Schema::table('transactions', function (Blueprint $table) {
            $table->enum('payment_method', self::OLD)->nullable()->change();
        });
    }
};
