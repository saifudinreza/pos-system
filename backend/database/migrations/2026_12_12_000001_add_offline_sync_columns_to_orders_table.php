<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Kolom untuk order yang dibuat kasir saat OFFLINE lalu disinkron belakangan
 * (POST /api/sync/orders, lihat docs/offline-pwa-plan.md).
 *
 *  - client_uuid       : UUID buatan perangkat = kunci idempotensi. Dikirim ulang
 *                        berkali-kali pun order hanya tercatat sekali (unique).
 *  - source            : 'online' (alur lama) | 'offline' (hasil sync).
 *  - device_created_at : jam transaksi menurut perangkat (mentah, untuk audit).
 *                        created_at order di-set ke jam efektif transaksi.
 *  - sync_flags        : catatan konflik untuk dicek admin, mis. stok minus,
 *                        harga berubah, jam perangkat tidak wajar.
 *
 * Semua kolom nullable/default, aman untuk data lama & SQLite (PHPUnit).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            $table->uuid('client_uuid')->nullable()->unique();
            $table->string('source', 10)->default('online');
            $table->timestamp('device_created_at')->nullable();
            $table->json('sync_flags')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            $table->dropUnique(['client_uuid']);
            $table->dropColumn(['client_uuid', 'source', 'device_created_at', 'sync_flags']);
        });
    }
};
