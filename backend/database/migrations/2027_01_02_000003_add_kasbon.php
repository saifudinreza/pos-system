<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

// Kasbon (#98). Nilai enum baru ditambahkan di AKHIR daftar, jadi data lama tidak
// berubah. DDL MySQL/TiDB tidak di-rollback: tiap langkah dicek supaya aman diulang.
return new class extends Migration
{
    private const METHODS = [
        'qris', 'bank_transfer', 'credit_card', 'gopay', 'ovo', 'cash',
        'shopeepay', 'echannel', 'cstore', 'dana', 'akulaku', 'kredivo', 'other',
    ];

    public function up(): void
    {
        Schema::table('transactions', function (Blueprint $table) {
            $table->enum('payment_method', [...self::METHODS, 'kasbon'])->nullable()->change();
        });

        if (! Schema::hasTable('debt_payments')) {
            Schema::create('debt_payments', function (Blueprint $table) {
                $table->id();
                $table->foreignId('tenant_id')->nullable()->constrained()->nullOnDelete();
                // restrictOnDelete: catatan uang tidak boleh ikut terhapus diam-diam
                $table->foreignId('customer_id')->constrained()->restrictOnDelete();
                $table->foreignId('order_id')->constrained()->restrictOnDelete();
                $table->foreignId('shift_id')->nullable()->constrained()->nullOnDelete();
                // nullOnDelete: menghapus akun tidak boleh menghapus catatan uang
                $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
                $table->decimal('amount', 12, 2);
                $table->string('method', 10);
                $table->string('note')->nullable();
                $table->uuid('client_key');
                $table->timestamps();
            });
        }

        // Kunci dari perangkat: cicilan yang dikirim dua kali hanya tercatat sekali
        if (! Schema::hasIndex('debt_payments', ['tenant_id', 'client_key'], 'unique')) {
            Schema::table('debt_payments', fn (Blueprint $t) => $t->unique(['tenant_id', 'client_key']));
        }
        if (! Schema::hasIndex('debt_payments', ['tenant_id', 'customer_id'])) {
            Schema::table('debt_payments', fn (Blueprint $t) => $t->index(['tenant_id', 'customer_id']));
        }
    }

    public function down(): void
    {
        // Menolak rollback kalau sudah ada data, supaya catatan utang tidak hilang
        if (DB::table('transactions')->where('payment_method', 'kasbon')->exists()) {
            throw new RuntimeException('Sudah ada transaksi kasbon, rollback dibatalkan.');
        }

        Schema::dropIfExists('debt_payments');
        Schema::table('transactions', function (Blueprint $table) {
            $table->enum('payment_method', self::METHODS)->nullable()->change();
        });
    }
};
