<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// Dulu unik untuk seluruh toko: toko kedua yang membuat kategori "Minuman" atau
// memakai SKU yang sama kena error 500. Data lama pasti lolos index baru karena
// aturannya lebih longgar. Index baru dibuat dulu supaya kolom tidak pernah tanpa index.
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('categories', fn (Blueprint $t) => $t->unique(['tenant_id', 'slug']));
        Schema::table('categories', fn (Blueprint $t) => $t->dropUnique(['slug']));
        Schema::table('products', fn (Blueprint $t) => $t->unique(['tenant_id', 'sku']));
        Schema::table('products', fn (Blueprint $t) => $t->dropUnique(['sku']));
    }

    public function down(): void
    {
        Schema::table('categories', fn (Blueprint $t) => $t->unique('slug'));
        Schema::table('categories', fn (Blueprint $t) => $t->dropUnique(['tenant_id', 'slug']));
        Schema::table('products', fn (Blueprint $t) => $t->unique('sku'));
        Schema::table('products', fn (Blueprint $t) => $t->dropUnique(['tenant_id', 'sku']));
    }
};
