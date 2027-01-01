<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Void pesanan lunas: PIN toko (hash) + jejak siapa, kapan, dan kenapa.
 * Semua kolom nullable, aman untuk data lama.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->string('void_pin')->nullable();
        });

        Schema::table('orders', function (Blueprint $table) {
            $table->string('void_reason')->nullable();
            $table->foreignId('voided_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('voided_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            $table->dropConstrainedForeignId('voided_by');
            $table->dropColumn(['void_reason', 'voided_at']);
        });

        Schema::table('tenants', function (Blueprint $table) {
            $table->dropColumn('void_pin');
        });
    }
};
