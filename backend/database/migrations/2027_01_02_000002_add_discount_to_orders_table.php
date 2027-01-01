<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// Diskon per transaksi (rupiah). Default 0 supaya order lama tidak berubah.
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('orders', 'discount')) {
            Schema::table('orders', fn (Blueprint $table) => $table->decimal('discount', 12, 2)->default(0));
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('orders', 'discount')) {
            Schema::table('orders', fn (Blueprint $table) => $table->dropColumn('discount'));
        }
    }
};
