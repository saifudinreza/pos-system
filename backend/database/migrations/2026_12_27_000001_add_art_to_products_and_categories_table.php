<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// Nama gambar pustaka yang dipilih pengguna (mis. "bakso" → /images/pustaka/bakso.webp
// di frontend). null = otomatis dari nama. Foto unggahan tetap di products.image.
return new class extends Migration
{
    public function up(): void
    {
        foreach (['products', 'categories'] as $name) {
            Schema::table($name, function (Blueprint $table) {
                $table->string('art', 40)->nullable();
            });
        }
    }

    public function down(): void
    {
        foreach (['products', 'categories'] as $name) {
            Schema::table($name, function (Blueprint $table) {
                $table->dropColumn('art');
            });
        }
    }
};
