<?php

namespace App\Services;

use App\Http\Controllers\Api\TransactionController;
use App\Models\Order;
use App\Models\Transaction;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * Menutup tagihan Snap yang masih aktif saat pesanan dilunasi dengan cara
 * lain, supaya pelanggan tidak membayar dua kali (#139).
 *
 * Tidak memakai SDK Midtrans: config-nya statis dan opsi curl-nya menumpuk.
 * Semua panggilan di sini WAJIB di luar DB::transaction.
 */
class MidtransBillService
{
    private const DOUBLE_PAYMENT = 'Pelanggan juga sudah membayar digital. Kembalikan salah satu pembayarannya.';

    private const CLOSE_FAILED = 'Pesanan sudah lunas, tetapi tagihan digital lama belum bisa ditutup. '
        . 'Minta pelanggan tidak membayarnya lagi, lalu cek dashboard Midtrans.';

    /** Ada panggilan yang gagal tersambung: tagihan lainnya tidak dicoba lagi. */
    private bool $unreachable = false;

    /**
     * Dipanggil SEBELUM pesanan dikunci. Kalau salah satu tagihan ternyata
     * sudah dibayar, pembayarannya diterapkan (pesanan jadi lunas).
     * Gagal menghubungi Midtrans = false, penjualan tetap jalan.
     */
    public function settleIfPaid(Order $order): bool
    {
        $this->unreachable = false;

        foreach ($this->openBills($order) as $bill) {
            $status = $this->status($order, $bill);

            if ($this->isPaid($status, $bill)) {
                $this->apply($bill, $status);

                // Pesanan bisa saja baru dibatalkan lewat jalur lain
                return $order->fresh()->isPaid();
            }

            if ($this->unreachable) {
                break;
            }
        }

        return false;
    }

    /**
     * Dipanggil SETELAH commit yang menandai pesanan lunas. Urutan ini wajib:
     * webhook cancel yang datang saat pesanan masih pending akan ikut
     * membatalkan pesanan dan mengembalikan stok.
     *
     * @return string|null Peringatan untuk kasir, null kalau semua tertutup
     */
    public function closePending(Order $order): ?string
    {
        // Pesanan sudah tersimpan lunas: kegagalan di sini tidak boleh jadi error 500
        try {
            return $this->closeAll($order);
        } catch (\Throwable $e) {
            Log::error('Gagal menutup tagihan Midtrans', ['order_id' => $order->id, 'error' => $e::class]);

            return self::CLOSE_FAILED;
        }
    }

    private function closeAll(Order $order): ?string
    {
        $this->unreachable = false;
        $failed = false;

        foreach ($this->openBills($order) as $bill) {
            $result = $this->unreachable ? 'failed' : $this->close($order, $bill);

            if ($result === 'closed') {
                // Bersyarat: webhook bisa sudah mengubah statusnya
                Transaction::whereKey($bill->id)->where('status', 'pending')->update(['status' => 'cancel']);
            }

            $failed = $failed || $result === 'failed';
        }

        // Dihitung dari database: webhook bisa mencatat pembayarannya lebih dulu
        $double = Transaction::where('order_id', $order->id)->where('status', 'settlement')->count() > 1;

        $warnings = array_filter([
            $double ? self::DOUBLE_PAYMENT : null,
            $failed ? self::CLOSE_FAILED : null,
        ]);

        return $warnings ? implode(' ', $warnings) : null;
    }

    private function openBills(Order $order): Collection
    {
        return Transaction::where('order_id', $order->id)
            ->where('status', 'pending')
            ->whereNotNull('snap_token')
            ->get();
    }

    /** @return string 'closed' | 'paid' | 'failed' */
    private function close(Order $order, Transaction $bill): string
    {
        $cancelCore = "/v2/{$bill->midtrans_order_id}/cancel";
        $response   = $this->call($order, $bill, 'post', 'api', $cancelCore);
        $code       = $response['code'] ?? null;

        // Pelanggan belum memilih metode: yang ada baru halaman Snap
        if ($code === 404) {
            $snap = $this->cancelSnap($order, $bill);
            if ($snap === null) {
                return 'failed';
            }
            $message = strtolower(implode(' ', (array) ($snap['body']['error_messages'] ?? [])));

            if (isset($snap['body']['canceled_at']) || str_contains($message, 'already canceled')) {
                return 'closed';
            }
            // Token Snap paling lama 7 hari. Kalau lebih muda, toko mungkin sudah ganti key.
            if (str_contains($message, 'token not found') && $bill->created_at->lt(now()->subDays(7))) {
                return 'closed';
            }

            if (! str_contains($message, 'on progress')) {
                return $this->failed($bill, $snap['code']);
            }

            // Pelanggan baru saja memilih metode: transaksinya sekarang ada
            $code = $this->call($order, $bill, 'post', 'api', $cancelCore)['code'] ?? null;
        }

        if ($code === 200) {
            // Supaya halaman Snap tidak bisa memulai pembayaran lain
            $this->cancelSnap($order, $bill, true);

            return 'closed';
        }

        if ($code === 412) {
            $status = $this->status($order, $bill);

            if ($this->isPaid($status, $bill)) {
                // Pesanan sudah lunas: pembayarannya hanya dicatat
                $this->apply($bill, $status);

                return 'paid';
            }
            if (in_array($status['transaction_status'] ?? null, ['cancel', 'expire', 'deny'], true)) {
                return 'closed';
            }
        }

        return $code === null ? 'failed' : $this->failed($bill, $code);
    }

    private function status(Order $order, Transaction $bill): array
    {
        return $this->call($order, $bill, 'get', 'api', "/v2/{$bill->midtrans_order_id}/status")['body'] ?? [];
    }

    /** capture+challenge sengaja tidak dihitung: applyNotification membacanya sebagai deny. */
    private function isPaid(array $status, Transaction $bill): bool
    {
        $state = $status['transaction_status'] ?? null;

        return ($status['order_id'] ?? null) === $bill->midtrans_order_id
            && ($state === 'settlement' || ($state === 'capture' && ($status['fraud_status'] ?? null) === 'accept'));
    }

    private function apply(Transaction $bill, array $status): void
    {
        $notification = new class($status) {
            public function __construct(private array $data) {}
            public function __get(string $name): mixed { return $this->data[$name] ?? null; }
            public function getResponse(): object { return (object) $this->data; }
        };

        app(TransactionController::class)->applyNotification($bill, $notification);
    }

    private function cancelSnap(Order $order, Transaction $bill, bool $bestEffort = false): ?array
    {
        $response = $this->call($order, $bill, 'post', 'app', "/snap/v1/transactions/{$bill->snap_token}/cancel", $bestEffort);

        if ($bestEffort && ! isset($response['body']['canceled_at'])) {
            Log::info('Halaman Snap tidak ikut ditutup', [
                'midtrans_order_id' => $bill->midtrans_order_id, 'code' => $response['code'] ?? null,
            ]);
        }

        return $response;
    }

    /**
     * Panggil Midtrans dengan key toko pemilik pesanan.
     *
     * @return array{code: int, body: array}|null null = gagal tersambung, 401, atau 5xx
     */
    private function call(
        Order $order, Transaction $bill, string $method, string $host, string $path, bool $bestEffort = false
    ): ?array {
        try {
            $tenant     = $order->tenant;
            $key        = $tenant?->midtrans_server_key ?? config('services.midtrans.server_key');
            $production = $tenant?->midtransIsProduction() ?? config('services.midtrans.is_production');
            $domain     = $production ? 'midtrans.com' : 'sandbox.midtrans.com';

            $response = Http::withBasicAuth((string) $key, '')
                ->acceptJson()
                ->connectTimeout(3)
                ->timeout(6)
                ->$method("https://{$host}.{$domain}{$path}");
        } catch (\Throwable $e) {
            $this->unreachable = $this->unreachable || ! $bestEffort;
            if (! $bestEffort) {
                $this->failed($bill, null);
            }

            return null;
        }

        $body = (array) $response->json();
        // Core API sering membalas HTTP 200, kode aslinya ada di status_code.
        // HTTP 200 tanpa status_code bukan jawaban Core yang sah (0 = gagal).
        $code = (int) ($body['status_code'] ?? ($host === 'api' && $response->ok() ? 0 : $response->status()));

        if ($code === 401 || $code >= 500) {
            if (! $bestEffort) {
                $this->failed($bill, $code);
            }

            return null;
        }

        return ['code' => $code, 'body' => $body];
    }

    /** Catat kegagalan tanpa key, token, atau isi respons. */
    private function failed(Transaction $bill, ?int $code): string
    {
        Log::warning('Tagihan Midtrans tidak bisa diproses', [
            'midtrans_order_id' => $bill->midtrans_order_id, 'code' => $code,
        ]);

        return 'failed';
    }
}
