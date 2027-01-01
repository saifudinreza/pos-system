<?php

namespace App\Http\Controllers\Api;

use App\Support\BusinessTime;
use App\Support\Tax;
use App\Exceptions\FonnteApiException;
use App\Exceptions\FonnteException;
use App\Exceptions\FonnteLimitException;
use App\Exceptions\FonnteNetworkException;
use App\Http\Controllers\Controller;
use App\Models\Customer;
use App\Models\DebtPayment;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Product;
use App\Models\Shift;
use App\Models\Transaction;
use App\Services\AuditLogService;
use App\Services\InventoryService;
use App\Services\WhatsAppService;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rule;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\ValidationException;

/**
 * OrderController, CRUD order & perubahan status.
 *
 * Poin penting:
 * - Semua transaksi WAJIB dalam shift aktif (lapisan pengaman backend;
 *   frontend juga sudah memblokir).
 * - Pembuatan order dibungkus DB::transaction + lockForUpdate pada produk
 *   (anti race stok minus) + pencatatan inventory ledger per item.
 * - Status paid mengirim struk WhatsApp via queue async (SendWhatsAppReceipt);
 *   pembatalan mengembalikan stok.
 * - Order lunas hanya bisa dibatalkan lewat void() dengan PIN toko.
 * - payment_method=kasbon di store(): order langsung paid, utang dicatat
 *   atas nama pelanggannya (lihat DebtController).
 */
class OrderController extends Controller
{
    // =============================================================
    // INDEX, ambil semua order (admin & kasir)
    // GET /api/orders
    // GET /api/orders?status=pending
    // GET /api/orders?date_from=2025-01-01&date_to=2025-12-31
    // GET /api/orders?payment_method=qris&payment_status=settlement
    // =============================================================
    /**
     * Daftar order dengan filter status, sumber, pembayaran, user, dan rentang tanggal.
     * Eager load user/items.product/transaction → tanpa N+1.
     *
     * @param Request $request Query: status?, source?, flagged?, payment_method?, payment_status?,
     *                          payment_check?, user_id?, date_from?, date_to?, per_page?
     * @return JsonResponse { message, data, meta pagination }
     */
    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'payment_method' => ['nullable', Rule::in(Transaction::METHODS)],
            'payment_status' => ['nullable', Rule::in(Transaction::STATUSES)],
        ]);

        $query = Order::with(['user', 'customer', 'items.product', 'transaction'])
                      // Untuk tanda "dibayar 2x" & "transaksi menunggu" di tabel
                      ->withCount([
                          'transactions as settled_count' => fn($t) => $t->where('status', 'settlement'),
                          'transactions as pending_tx_count' => fn($t) => $t->where('status', 'pending'),
                      ])
                      ->latest();
        // ↑ with() = eager load semua relasi sekaligus
        // items.product = load items dulu, lalu tiap item load productnya
        // latest() = urut dari yang terbaru (order by created_at desc)

        // ----- FILTER STATUS -----
        if ($request->filled('status')) {
            $query->where('status', $request->status);
        }

        // ----- FILTER PEMBAYARAN -----
        // Dicocokkan ke transaksi yang sama dengan yang ditampilkan
        foreach (['payment_method' => 'payment_method', 'payment_status' => 'status'] as $param => $column) {
            if ($request->filled($param)) {
                $query->where(
                    Transaction::select($column)->whereColumn('transactions.order_id', 'orders.id')
                        ->representative()->limit(1),
                    '=',
                    $request->input($param)
                );
            }
        }

        // Dibayar lebih dari sekali, atau transaksi menunggu tertinggal
        // pada order yang sudah lunas/batal (pending biasa tidak ikut)
        if ($request->boolean('payment_check')) {
            $query->where(fn($q) => $q
                ->whereHas('transactions', fn($t) => $t->where('status', 'settlement'), '>=', 2)
                ->orWhere(fn($q) => $q->where('orders.status', '!=', 'pending')
                    ->whereHas('transactions', fn($t) => $t->where('status', 'pending'))));
        }

        // ----- FILTER USER -----
        // Filter order hasil kasir offline / yang punya catatan konflik sync
        if ($request->filled('source')) {
            $query->where('source', $request->source);
        }
        if ($request->boolean('flagged')) {
            $query->whereNotNull('sync_flags');
        }

        if ($request->filled('user_id')) {
            $query->where('user_id', $request->user_id);
        }

        // ----- FILTER TANGGAL -----
        if ($request->filled('date_from')) {
            $query->where('created_at', '>=', BusinessTime::range($request->date_from, $request->date_from)[0]);
            // ↑ whereDate() = compare hanya bagian tanggalnya saja
            // Tidak terpengaruh jam/menit/detik
        }

        if ($request->filled('date_to')) {
            $query->where('created_at', '<=', BusinessTime::range($request->date_to, $request->date_to)[1]);
        }

        $perPage = min($request->get('per_page', 10), 100);
        $orders  = $query->paginate($perPage);
        Order::preloadDebtPayments($orders->items());

        return response()->json([
            'message' => 'Data order berhasil diambil.',
            'data'    => $orders->map(fn($o) => $this->formatOrder($o)),
            'meta'    => [
                'current_page' => $orders->currentPage(),
                'per_page'     => $orders->perPage(),
                'total'        => $orders->total(),
                'last_page'    => $orders->lastPage(),
            ],
        ], 200);
    }

    // =============================================================
    // MY ORDERS, riwayat order milik customer yang login
    // GET /api/orders/my/history
    // =============================================================
    /**
     * Riwayat order milik user yang sedang login (pagination 10).
     *
     * @param Request $request Request ber-autentikasi
     * @return JsonResponse { message, data, meta pagination }
     */
    public function myOrders(Request $request): JsonResponse
    {
        $orders = Order::with(['items.product', 'transaction'])
                       ->where('user_id', $request->user()->id)
                       // ↑ Hanya ambil order milik user yang sedang login
                       ->latest()
                       ->paginate(10);
        Order::preloadDebtPayments($orders->items());

        return response()->json([
            'message' => 'Riwayat order kamu berhasil diambil.',
            'data'    => $orders->map(fn($o) => $this->formatOrder($o)),
            'meta'    => [
                'current_page' => $orders->currentPage(),
                'per_page'     => $orders->perPage(),
                'total'        => $orders->total(),
                'last_page'    => $orders->lastPage(),
            ],
        ], 200);
    }

    // =============================================================
    // SHOW, detail satu order
    // GET /api/orders/{id}
    // =============================================================
    /**
     * Detail satu order. Role `user` hanya boleh lihat order miliknya sendiri.
     *
     * @param Request $request Request ber-autentikasi
     * @param int     $id      ID order
     * @return JsonResponse 200 detail / 403 / 404
     */
    public function show(Request $request, int $id): JsonResponse
    {
        $order = Order::with(['user', 'customer', 'items.product', 'transaction', 'transactions'])->find($id);

        if (! $order) {
            return response()->json([
                'message' => 'Order tidak ditemukan.',
            ], 404);
        }

        // Kalau bukan admin/kasir, hanya boleh lihat order sendiri
        $user = $request->user();
        if ($user->role === 'user' && $order->user_id !== $user->id) {
            return response()->json([
                'message' => 'Kamu tidak punya akses ke order ini.',
            ], 403);
        }

        return response()->json([
            'message' => 'Detail order berhasil diambil.',
            'data'    => $this->formatOrder($order),
        ], 200);
    }

    // =============================================================
    // STORE, buat order baru dari cart
    // POST /api/orders
    // Body:
    // {
    //   "items": [
    //     { "product_id": 1, "quantity": 2 },
    //     { "product_id": 3, "quantity": 1 }
    //   ],
    //   "notes": "Tolong dibungkus"
    // }
    // =============================================================
    /**
     * Buat order dari cart (dalam DB::transaction).
     *
     * Alur: validasi → cek shift aktif → lock produk satu per satu (cek stok,
     * snapshot harga/cost, kurangi stok) → hitung PPN 11% → temukan/buat
     * customer dari nomor HP → simpan order + items → catat inventory ledger
     * (sale). Semua gagal → rollback total.
     *
     * @param Request $request Body: { items: [{ product_id, quantity }], notes?, customer_phone?,
     *                          discount?, payment_method?: "kasbon", client_uuid? }
     * @return JsonResponse 201 order / 200 kasbon kiriman ulang / 422 shift belum dibuka / 422 stok kurang
     */
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'items'                => ['required', 'array', 'min:1'],
            'items.*.product_id'   => ['required', 'exists:products,id'],
            'items.*.quantity'     => ['required', 'integer', 'min:1'],
            'notes'                => ['nullable', 'string', 'max:500'],
            'customer_phone'       => ['nullable', 'string', 'max:20'],
            // ↑ Nomor HP customer untuk kirim struk WA, boleh kosong
            'discount'             => ['nullable', 'integer', 'min:0'],
            // ↑ Diskon transaksi dalam rupiah penuh, maksimal sebesar subtotal
            'payment_method'       => ['nullable', 'in:kasbon'],
            'client_uuid'          => ['required_if:payment_method,kasbon', 'uuid'],
            // ↑ Kunci dari perangkat supaya kasbon tidak tercatat dua kali
        ]);

        $kasbon = ($validated['payment_method'] ?? null) === 'kasbon';

        if ($kasbon) {
            if (! in_array($request->user()->role, ['admin', 'kasir', 'developer'], true)) {
                return response()->json(['message' => 'Akses ditolak.'], 403);
            }
            if (! $request->user()->tenant_id) {
                return response()->json(['message' => 'Akun ini tidak terhubung ke toko.'], 422);
            }
            if (! preg_match('/^628\d{7,12}$/', Customer::normalizePhone($validated['customer_phone'] ?? null) ?? '')) {
                return response()->json(['message' => 'Kasbon wajib mengisi nomor HP seluler pelanggan yang benar.'], 422);
            }
            if ($replay = $this->kasbonReplay($validated, $request)) {
                return $replay;
            }
        }

        // ----- WAJIB ADA SHIFT AKTIF -----
        // Setiap transaksi HARUS terjadi di dalam shift yang sedang berjalan,
        // supaya rekonsiliasi kas saat tutup shift selalu akurat.
        // Shift bersifat per-tenant (dipakai bersama semua kasir), jadi tidak
        // difilter per-user, TenantScope otomatis membatasi ke tenant ini.
        // (Frontend juga sudah memblokir, ini lapisan pengaman di backend.)
        $shift = Shift::where('status', 'open')
            ->latest('opened_at')
            ->first();

        if (! $shift) {
            return response()->json([
                'message'   => 'Belum ada shift yang dibuka. Buka shift terlebih dahulu sebelum bertransaksi.',
                'no_shift'  => true,
            ], 422);
        }

        // ===== JALANKAN DALAM DATABASE TRANSACTION =====
        // ↑ DB::transaction() = semua query di dalamnya harus sukses semua
        // Kalau ada 1 yang gagal, semua dibatalkan (rollback)
        // Mencegah stok berkurang tapi order tidak tersimpan
        $create = function () use ($validated, $request, $shift, $kasbon) {

            $subtotal = 0;
            $items    = [];

            // ----- VALIDASI STOK & HITUNG TOTAL -----
            foreach ($validated['items'] as $item) {

                $product = Product::lockForUpdate()->find($item['product_id']);
                // ↑ lockForUpdate() = lock baris ini di database
                // Mencegah 2 user beli produk yang sama secara bersamaan
                // sehingga stok tidak minus

                // Produk bisa null kalau product_id dari tenant lain (rule
                // exists: tidak menghormati Global Scope) → jadikan 422
                // alih-alih error 500.
                if (! $product) {
                    throw ValidationException::withMessages([
                        'items.*.product_id' => 'Produk tidak ditemukan.',
                    ]);
                }

                if (! $product->is_active) {
                    throw new \Exception("Produk {$product->name} tidak tersedia.");
                }

                // Kasbon: 422 supaya kasir tahu pasti tidak tercatat
                if ($kasbon && $product->stock < $item['quantity']) {
                    throw ValidationException::withMessages([
                        'items' => "Stok {$product->name} tidak cukup. Stok tersedia: {$product->stock}.",
                    ]);
                }

                if ($product->stock < $item['quantity']) {
                    throw new \Exception(
                        "Stok {$product->name} tidak cukup. Stok tersedia: {$product->stock}."
                    );
                    // ↑ Kalau stok kurang, lempar exception
                    // DB::transaction() otomatis rollback semua perubahan
                }

                $itemSubtotal = $product->price * $item['quantity'];
                $subtotal    += $itemSubtotal;

                $items[] = [
                    'product_id' => $product->id,
                    'quantity'   => $item['quantity'],
                    'price'      => $product->price,
                    // ↑ Snapshot harga saat ini, penting!
                    // Kalau harga produk berubah besok, harga di order ini tetap
                    'cost'       => $product->cost,
                    // ↑ Snapshot harga modal (COGS), dipakai laporan profit.
                    // Null kalau produk belum diisi cost-nya.
                    'subtotal'   => $itemSubtotal,
                    // Snapshot stok untuk pencatatan ledger
                    'before_stock' => $product->stock,
                    'after_stock'  => $product->stock - $item['quantity'],
                ];

                // Kurangi stok produk
                $product->decreaseStock($item['quantity']);
                // ↑ Method dari Model Product: $this->decrement('stock', $quantity)
            }

            // ----- HITUNG TAX & TOTAL -----
            $discount = (int) ($validated['discount'] ?? 0);
            if ($discount > $subtotal) {
                throw ValidationException::withMessages(['discount' => 'Diskon tidak boleh melebihi subtotal.']);
            }
            $tax   = Tax::amount($subtotal - $discount, Tax::rateFor($request->user()->tenant));
            // ↑ PPN 11% dari harga setelah diskon, atau 0 kalau toko mematikan PPN
            $total = $subtotal - $discount + $tax;

            // Cicilan dalam rupiah penuh, jadi utangnya juga harus begitu
            if ($kasbon && ($total < 1 || abs($total - round($total)) > 0.001)) {
                throw ValidationException::withMessages([
                    'payment_method' => 'Kasbon hanya untuk total minimal Rp 1 dalam rupiah penuh.',
                ]);
            }

            // ----- CARI / BUAT PELANGGAN -----
            // Nomor HP yang diisi kasir otomatis jadi entitas customer
            // (CRM): kalau sudah pernah belanja dengan nomor itu, order ini
            // tertaut ke pelanggan yang sama.
            $customer = Customer::findOrCreateByPhone(
                $validated['customer_phone'] ?? null,
                $request->user()->tenant_id
            );

            // ----- BUAT ORDER -----
            $order = Order::create([
                'tenant_id'      => $request->user()->tenant_id,
                'user_id'        => $request->user()->id,
                'customer_id'    => $customer?->id,
                'shift_id'       => $shift->id,
                'order_number'   => Order::generateOrderNumber(),
                'status'         => $kasbon ? 'paid' : 'pending',
                'client_uuid'    => $kasbon ? $validated['client_uuid'] : null,
                'subtotal'       => $subtotal,
                'discount'       => $discount,
                'tax'            => $tax,
                'total'          => $total,
                'notes'          => $validated['notes'] ?? null,
                'customer_phone' => $validated['customer_phone'] ?? null,
            ]);

            // ----- SIMPAN ITEMS -----
            $order->items()->createMany($items);
            // ↑ createMany() = insert banyak baris sekaligus lebih efisien
            // dari pada loop insert satu-satu

            // ----- CATAT PERGERAKAN STOK (inventory ledger) -----
            foreach ($items as $item) {
                InventoryService::record(
                    $item['product_id'],
                    $request->user()->tenant_id,
                    'sale',
                    $item['quantity'],
                    $item['before_stock'],
                    $item['after_stock'],
                    'order',
                    $order->id,
                    $request->user()->id
                );
            }

            // Kasbon: pendapatan diakui sekarang, bukan uang tunai
            if ($kasbon) {
                Transaction::create([
                    'order_id'          => $order->id,
                    'midtrans_order_id' => $order->order_number . '-kasbon',
                    'status'            => 'settlement',
                    'payment_method'    => 'kasbon',
                    'amount'            => $total,
                    'paid_at'           => now(),
                ]);
            }

            return $order;
        };

        try {
            $order = DB::transaction($create);
        } catch (UniqueConstraintViolationException $e) {
            // Dua kiriman bersamaan dengan client_uuid sama: yang kalah di-rollback
            $replay = $kasbon ? $this->kasbonReplay($validated, $request) : null;

            return $replay ?? throw $e;
        }

        // Load relasi setelah transaction selesai
        $order->load(['user', 'customer', 'items.product', 'transaction']);

        return response()->json([
            'message' => $kasbon ? 'Kasbon berhasil dicatat.' : 'Order berhasil dibuat. Lanjutkan ke pembayaran.',
            'data'    => $this->formatOrder($order),
        ], 201);
    }

    /** Balasan untuk kasbon yang client_uuid-nya sudah tersimpan, null kalau belum. */
    private function kasbonReplay(array $data, Request $request): ?JsonResponse
    {
        // Dicari lintas toko karena unique index client_uuid global
        $order = Order::withoutGlobalScopes()->where('client_uuid', $data['client_uuid'])->first();

        if (! $order) {
            return null;
        }
        if ((int) $order->tenant_id !== (int) $request->user()->tenant_id
            || $order->transaction?->payment_method !== 'kasbon') {
            return response()->json(['message' => 'client_uuid sudah dipakai.'], 422);
        }
        if ($order->status !== 'paid') {
            return response()->json(['message' => 'Kasbon ini sudah di-void. Buat transaksi baru.'], 422);
        }
        if (! $this->sameSale($order, $data)) {
            return response()->json([
                'message' => 'Kasbon sebelumnya sudah tercatat dengan isi yang berbeda. Cek menu Pesanan sebelum membuat yang baru.',
            ], 422);
        }

        return response()->json([
            'message' => 'Kasbon ini sudah tercatat.',
            'data'    => $this->formatOrder($order->load(['user', 'customer', 'items.product'])),
        ], 200);
    }

    /** Barang, jumlah, diskon, pelanggan, dan catatan sama dengan yang tersimpan. */
    private function sameSale(Order $order, array $data): bool
    {
        $quantities = fn ($items) => collect($items)->groupBy('product_id')
            ->map(fn ($rows) => (int) $rows->sum('quantity'))->sortKeys()->all();

        return $quantities($order->items()->get()->toArray()) === $quantities($data['items'])
            && (int) $order->discount === (int) ($data['discount'] ?? 0)
            && Customer::normalizePhone($order->customer_phone) === Customer::normalizePhone($data['customer_phone'] ?? null)
            && (string) $order->notes === (string) ($data['notes'] ?? '');
    }

    // =============================================================
    // UPDATE STATUS, update status order
    // PATCH /api/orders/{id}/status
    // Role: admin & kasir
    // =============================================================
    /**
     * Ubah status order: pending → paid/cancelled.
     *
     * - cancelled: hanya untuk order pending (lihat cancelOrder()).
     * - paid: tandai paid, buat Transaction settlement untuk tunai kalau
     *   belum ada settlement, lalu dispatch struk WhatsApp (async).
     * Order lunas hanya bisa dibatalkan lewat void() (wajib PIN), dan order
     * yang sudah dibatalkan tidak bisa diubah lagi.
     *
     * @param Request $request Body: { status, payment_method? }
     * @param int     $id      ID order
     * @return JsonResponse 200 / 404 / 422
     */
    public function updateStatus(Request $request, int $id): JsonResponse
    {
        if (! Order::whereKey($id)->exists()) {
            return response()->json([
                'message' => 'Order tidak ditemukan.',
            ], 404);
        }

        $validated = $request->validate([
            'status'         => ['required', 'in:pending,paid,cancelled'],
            'payment_method' => ['nullable', 'string', 'in:cash,qris,bank_transfer,credit_card,other'],
        ]);

        // Baris order dikunci supaya status yang dicek tidak berubah di tengah jalan.
        [$order, $error] = DB::transaction(function () use ($id, $validated) {
            $order = Order::with('items.product')->lockForUpdate()->find($id);

            if ($order->status === 'cancelled') {
                return [$order, 'Order yang sudah dibatalkan tidak bisa diubah.'];
            }
            if ($order->status === 'paid' && $validated['status'] !== 'paid') {
                return [$order, 'Order yang sudah lunas hanya bisa dibatalkan lewat Void.'];
            }

            if ($validated['status'] === 'cancelled') {
                $this->cancelOrder($order);
            } elseif ($validated['status'] === 'paid' && $order->status !== 'paid') {
                $order->update(['status' => 'paid']);

                // Buat Transaction record untuk pembayaran tunai jika belum ada settlement
                $hasSettlement = Transaction::where('order_id', $order->id)
                    ->where('status', 'settlement')
                    ->exists();

                if (! $hasSettlement) {
                    $method = $validated['payment_method'] ?? 'cash';
                    Transaction::create([
                        'order_id'          => $order->id,
                        'midtrans_order_id' => $order->order_number . '-' . $method . '-' . time(),
                        'status'            => 'settlement',
                        'payment_method'    => $method,
                        'amount'            => $order->total,
                        'paid_at'           => now(),
                    ]);
                }
            } else {
                $order->update(['status' => $validated['status']]);
            }

            return [$order, null];
        });

        if ($error) {
            return response()->json(['message' => $error], 422);
        }

        $order = $order->fresh()->load(['user', 'customer', 'items.product', 'transaction']);

        if ($validated['status'] === 'paid') {
            \App\Jobs\SendWhatsAppReceipt::dispatch($order->id);
        }

        return response()->json([
            'message' => 'Status order berhasil diupdate.',
            'data'    => $this->formatOrder($order),
        ], 200);
    }

    /**
     * Kirim struk WhatsApp dari tombol di kasir. Nomor tujuan dan isi pesan
     * diambil dari order yang tersimpan, bukan dari kiriman browser.
     * POST /api/orders/{id}/receipt
     *
     * @param int $id ID order
     * @return JsonResponse 200 / 404 / 422
     */
    public function sendReceipt(WhatsAppService $whatsapp, int $id): JsonResponse
    {
        $order = Order::with(['tenant', 'user', 'items.product', 'transaction'])->find($id);

        if (! $order) {
            return response()->json(['message' => 'Order tidak ditemukan.'], 404);
        }
        // Popup Midtrans bisa selesai lebih dulu daripada webhook-nya
        if ($order->status === 'pending' && $order->customer_phone && $order->transaction?->status === 'pending') {
            return response()->json(['message' => 'Pembayaran sedang dikonfirmasi. Struk akan terkirim otomatis.'], 422);
        }
        if ($order->status !== 'paid') {
            return response()->json(['message' => 'Struk hanya bisa dikirim untuk order yang sudah lunas.'], 422);
        }
        if (! $order->customer_phone) {
            return response()->json(['message' => 'Nomor HP pelanggan belum diisi di order ini.'], 422);
        }

        try {
            $whatsapp->sendReceipt($order);
        } catch (FonnteException $e) {
            Log::warning("Struk WA gagal dikirim: {$e->getMessage()} | order {$order->order_number}");

            return response()->json(['message' => match (true) {
                $e instanceof FonnteLimitException   => $e->getMessage(),
                $e instanceof FonnteNetworkException => 'WhatsApp sedang tidak bisa dihubungi. Coba lagi sebentar lagi.',
                // Kode 200 = layanan menjawab, tapi pesannya ditolak
                $e instanceof FonnteApiException && $e->getCode() === 200
                    => 'Struk ditolak WhatsApp. Periksa nomor HP pelanggan. Kalau sudah benar, coba lagi nanti.',
                default => 'Layanan struk WhatsApp sedang tidak tersedia. Cetak struk dulu, lalu coba lagi nanti.',
            }], 422);
        }

        return response()->json(['message' => 'Struk terkirim ke WhatsApp pelanggan.']);
    }

    // =============================================================
    // VOID, batalkan order yang sudah lunas
    // POST /api/orders/{id}/void
    // Role: admin, kasir, developer (semua wajib PIN toko)
    // =============================================================
    /**
     * Void order lunas: stok kembali, tercatat di ledger & audit log.
     * Order dari shift yang sudah ditutup ditolak (kasnya sudah direkap).
     * Refund Midtrans tidak otomatis, dikembalikan manual oleh toko.
     * Kasbon yang sudah punya cicilan ditolak (uangnya sudah tercatat).
     *
     * @param Request $request Body: { pin, reason }
     * @param int     $id      ID order
     * @return JsonResponse 200 / 404 / 422 / 429
     */
    public function void(Request $request, int $id): JsonResponse
    {
        $order = Order::with('tenant')->find($id);

        if (! $order) {
            return response()->json(['message' => 'Order tidak ditemukan.'], 404);
        }

        $validated = $request->validate([
            'pin'    => ['required', 'digits:6'],
            'reason' => ['required', 'string', 'max:255'],
        ]);

        $pinHash = $order->tenant?->void_pin;

        if (! $pinHash) {
            return response()->json([
                'message'     => 'PIN void belum diatur. Minta admin toko mengaturnya di menu Profil.',
                'pin_not_set' => true,
            ], 422);
        }

        if (! Hash::check($validated['pin'], $pinHash)) {
            AuditLogService::log('void_failed', 'order', $order->id);

            return response()->json(['message' => 'PIN salah.'], 422);
        }

        [$order, $error] = DB::transaction(function () use ($id, $validated, $request) {
            $order = Order::with(['items.product', 'shift'])->lockForUpdate()->find($id);

            if ($order->status !== 'paid') {
                return [$order, 'Hanya order lunas yang bisa di-void.'];
            }
            if ($order->shift?->status === 'closed') {
                return [$order, 'Shift order ini sudah ditutup, order tidak bisa di-void.'];
            }

            // lockForUpdate: cicilan yang baru saja di-commit harus terbaca
            if (Transaction::where('order_id', $order->id)->where('payment_method', 'kasbon')->exists()
                && DebtPayment::where('order_id', $order->id)->lockForUpdate()->first()) {
                return [$order, 'Kasbon ini sudah ada cicilan, jadi tidak bisa di-void.'];
            }

            $this->cancelOrder($order);
            $order->update([
                'void_reason' => $validated['reason'],
                'voided_by'   => $request->user()->id,
                'voided_at'   => now(),
            ]);

            return [$order, null];
        });

        if ($error) {
            return response()->json(['message' => $error], 422);
        }

        AuditLogService::log('voided', 'order', $order->id, ['status' => 'paid'], [
            'status' => 'cancelled',
            'reason' => $validated['reason'],
        ]);

        return response()->json([
            'message' => 'Order berhasil di-void. Stok sudah dikembalikan.',
            'data'    => $this->formatOrder($order->fresh()->load(['user', 'customer', 'items.product', 'transaction'])),
        ], 200);
    }

    /**
     * Batalkan order: kembalikan stok tiap item (ledger 'cancel') dan cancel
     * transaksi yang masih pending. Panggil di dalam DB::transaction dengan
     * baris order sudah dikunci.
     */
    private function cancelOrder(Order $order): void
    {
        foreach ($order->items as $item) {
            $product     = $item->product()->lockForUpdate()->first();
            $beforeStock = $product->stock;
            $product->increment('stock', $item->quantity);
            InventoryService::record(
                $item->product_id,
                $order->tenant_id,
                'cancel',
                $item->quantity,
                $beforeStock,
                $beforeStock + $item->quantity,
                'order',
                $order->id
            );
        }
        $order->update(['status' => 'cancelled']);

        Transaction::where('order_id', $order->id)
            ->where('status', 'pending')
            ->update(['status' => 'cancel']);
    }

    // =============================================================
    // HELPER, format data order untuk response
    // =============================================================
    /**
     * Format order untuk response. Relasi dibaca hanya kalau sudah di-load
     * (relationLoaded) → tidak memicu lazy loading tambahan.
     *
     * @param Order $order Order yang akan diformat
     * @return array Data order siap-JSON
     */
    private function formatOrder(Order $order): array
    {
        return [
            'id'           => $order->id,
            'order_number' => $order->order_number,
            'status'       => $order->status,
            'subtotal'     => $order->subtotal,
            'discount'     => $order->discount,
            'tax'          => $order->tax,
            'total'        => $order->total,
            'notes'          => $order->notes,
            'customer_phone' => $order->customer_phone,
            // Pembeli. 'user' di bawah adalah KASIR yang membuat order.
            'customer_name'  => $order->customerLabel(),
            'user'           => $order->relationLoaded('user') ? [
                'id'   => $order->user->id,
                'name' => $order->user->name,
            ] : null,
            'items'        => $order->relationLoaded('items')
                ? $order->items->map(fn($item) => [
                    'id'           => $item->id,
                    'product_id'   => $item->product_id,
                    'product_name' => $item->product->name ?? '-',
                    'quantity'     => $item->quantity,
                    'price'        => $item->price,
                    // ↑ Harga snapshot saat order dibuat, bukan harga sekarang
                    'subtotal'     => $item->subtotal,
                ])
                : [],
            'transaction'  => $order->relationLoaded('transaction') && $order->transaction
                ? [
                    'status'         => $order->transaction->status,
                    'payment_method' => $order->transaction->payment_method,
                    'paid_at'        => $order->transaction->paid_at?->wibUntukParse()->format('d M Y H:i'),
                ]
                : null,
            // Hanya di daftar (hasil withCount di index)
            ...(isset($order->settled_count) ? [
                'settled_count'    => (int) $order->settled_count,
                'leftover_pending' => $order->status !== 'pending' && $order->pending_tx_count > 0,
            ] : []),
            // Semua percobaan pembayaran, hanya di detail
            ...($order->relationLoaded('transactions') ? [
                'transactions' => $order->transactions->map(fn($t) => [
                    'id'                      => $t->id,
                    'status'                  => $t->status,
                    'payment_method'          => $t->payment_method,
                    'amount'                  => $t->amount,
                    'paid_at'                 => $t->paid_at?->wibUntukParse()->format('d M Y H:i'),
                    'created_at'              => $t->created_at->wibUntukParse()->format('d M Y H:i'),
                    'midtrans_order_id'       => $t->midtrans_order_id,
                    'midtrans_transaction_id' => $t->midtrans_transaction_id,
                    // Tunai bisa menyimpan snap_token dari percobaan digital yang ditinggalkan
                    'is_midtrans'             => $t->payment_method !== 'cash' && ($t->snap_token || $t->midtrans_transaction_id),
                ]),
            ] : []),
            // Utang: null kalau bukan kasbon
            'kasbon'       => $order->relationLoaded('transaction')
                ? $order->kasbonSummary($order->transaction?->payment_method)
                : null,
            'created_at'   => $order->created_at->wibUntukParse()->format('d M Y H:i'),
            'void'         => $order->voided_at ? [
                'reason' => $order->void_reason,
                'by'     => $order->voidedBy?->name,
                'at'     => $order->voided_at->wib()->format('d M Y H:i'),
            ] : null,
            // Order hasil sync kasir offline + catatan konflik untuk dicek admin
            'source'       => $order->source ?? 'online',
            'sync_flags'   => $order->sync_flags ?? [],
        ];
    }
}