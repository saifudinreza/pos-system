<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Tenant;
use App\Services\AuditLogService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

/**
 * QrisController, foto QRIS statis milik toko untuk pembayaran manual di kasir
 * (tanpa Midtrans, semua paket).
 *
 * Hanya admin/developer yang boleh mengubah (lihat routes/api.php): kalau kasir
 * bisa mengganti QR, uang pelanggan bisa dialihkan ke rekening pribadi.
 * Tenant selalu diambil dari user yang login, tidak pernah dari input.
 */
class QrisController extends Controller
{
    /**
     * Unggah atau ganti foto QRIS toko.
     * POST /api/tenant/qris (multipart: image)
     */
    public function store(Request $request): JsonResponse
    {
        $request->validate([
            'image' => ['required', 'image', 'mimes:jpg,jpeg,png,webp', 'max:2048'],
        ]);

        $tenant = $request->user()->tenant;
        if (! $tenant) {
            return response()->json(['message' => 'Akun ini belum terhubung ke toko mana pun.'], 422);
        }

        $path = $request->file('image')->store('qris', $this->disk());
        if (! $path) {
            return response()->json(['message' => 'Gagal menyimpan gambar. Coba lagi.'], 500);
        }

        $this->replaceImage($tenant, $path);

        return response()->json([
            'message' => 'QRIS toko berhasil disimpan.',
            'data'    => ['qris_image_url' => url('/api/media/' . $path)],
        ]);
    }

    /**
     * Hapus foto QRIS toko (tombol QRIS di kasir ikut hilang).
     * DELETE /api/tenant/qris
     */
    public function destroy(Request $request): JsonResponse
    {
        $tenant = $request->user()->tenant;
        if (! $tenant) {
            return response()->json(['message' => 'Akun ini belum terhubung ke toko mana pun.'], 422);
        }

        $this->replaceImage($tenant, null);

        return response()->json(['message' => 'QRIS toko dihapus.']);
    }

    /** Simpan path baru, hapus file lama, dan catat di audit log. */
    private function replaceImage(Tenant $tenant, ?string $path): void
    {
        $old = $tenant->qris_image;
        $tenant->update(['qris_image' => $path]);

        if ($old) {
            Storage::disk($this->disk())->delete($old);
        }

        AuditLogService::log('updated', 'tenant', $tenant->id, ['qris_image' => $old], ['qris_image' => $path]);
    }

    /** Sama dengan disk yang dibaca proxy /api/media. */
    private function disk(): string
    {
        return ! empty(config('filesystems.disks.r2.key')) ? 'r2' : 'public';
    }
}
