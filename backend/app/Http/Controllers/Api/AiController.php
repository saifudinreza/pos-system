<?php

namespace App\Http\Controllers\Api;

use App\Models\OrderItem;
use App\Support\BusinessTime;
use App\Http\Controllers\Controller;
use App\Jobs\ProcessAiJob;
use App\Models\AiChatUsage;
use App\Models\AiJob;
use App\Models\AiQueryLog;
use App\Models\DebtPayment;
use App\Models\Order;
use App\Models\Product;
use App\Models\Transaction;
use App\Models\User;
use App\Services\GroqService;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;


/**
 * AiController, semua endpoint AI KasirAI (chat, prediksi stok, rekomendasi).
 *
 * AI berjalan ASYNC via job queue (ProcessAiJob): controller hanya membangun
 * prompt (masih dalam konteks auth() → isolasi tenant aman), lalu mengembalikan
 * 202 + job_id yang dipoll frontend lewat GET /api/ai/jobs/{id}.
 *
 * Kuota: FREE = 5 prompt/bulan kalender, Pro = 10/hari, Enterprise = 50/hari,
 * developer = unlimited (null = nilai valid, jangan pakai ?? untuk fallback).
 * Cek kuota + increment dibungkus DB::transaction + lockForUpdate supaya
 * request paralel tidak tembus limit.
 */
class AiController extends Controller
{
    public function __construct(private GroqService $groq) {}

    /**
     * Limit kuota AI BULANAN untuk user yang sedang login.
     * FREE = 5 prompt/bulan (trial). Pro/Enterprise = null (tidak dibatasi
     * per bulan, mereka memakai kuota harian, lihat dailyLimit()).
     * developer = null (tak terbatas). Kasir mengikuti plan admin tenant-nya.
     */
    private function monthlyLimit(): ?int
    {
        $user = request()->user();

        if (! $user || $user->role === 'developer') {
            return null;
        }

        $plan = $this->getEffectivePlan($user);

        return $plan === 'free' ? (int) config('ai.free_monthly_limit', 5) : null;
    }

    /**
     * Limit kuota AI HARIAN untuk user yang sedang login.
     * FREE = null (tetap pakai kuota bulanan), Pro = 10/hari,
     * Enterprise = 50/hari, developer = null (tak terbatas).
     * null = unlimited, jangan pakai ?? untuk fallback!
     */
    private function dailyLimit(): ?int
    {
        return $this->dailyLimitFor(request()->user());
    }

    /** Versi per-user (dipakai halaman monitoring di stats()). */
    private function dailyLimitFor(?User $user): ?int
    {
        if (! $user || $user->role === 'developer') {
            return null;
        }

        $plan = $this->getEffectivePlan($user);

        if ($plan === 'enterprise') {
            return (int) config('ai.enterprise_daily_limit', 50);
        }

        if ($plan === 'pro') {
            return (int) config('ai.pro_daily_limit', 10);
        }

        return null;
    }

    /** Limit yang BERLAKU untuk user tertentu (dipakai monitoring statistik). */
    private function limitForUser(User $user): ?int
    {
        if ($user->role === 'developer') {
            return null;
        }

        $plan = $this->getEffectivePlan($user);

        if ($plan === 'free') {
            return (int) config('ai.free_monthly_limit', 5);
        }

        if ($plan === 'enterprise') {
            return (int) config('ai.enterprise_daily_limit', 50);
        }

        return (int) config('ai.pro_daily_limit', 10);
    }

    /**
     * Ambang batas warning kuota (persen dari limit).
     * Dipakai untuk menyalakan flag `warning` di payload usage.
     */
    private function warningThresholdPct(): int
    {
        return config('ai.warning_threshold_pct', 30);
    }

    // =============================================================
    // USAGE, sisa kuota AI user yang login (dihitung per bulan)
    // GET /api/ai/usage-today
    // =============================================================
    /**
     * Sisa kuota AI user yang login.
     * Free dihitung per bulan, Pro/Enterprise per hari, developer unlimited.
     *
     * @return JsonResponse { used, remaining, limit, warning, period }
     */
    public function usageToday(): JsonResponse
    {
        return response()->json($this->usagePayload());
    }

    // =============================================================
    // QUERY, analisis penjualan natural language
    // POST /api/ai/query
    // =============================================================
    /**
     * Analisis penjualan natural language (endpoint chat utama).
     *
     * Alur: cek kuota → validasi → hitung penjualan 3 periode
     * (hari_ini/minggu_ini/bulan_ini, whereBetween BUKAN whereMonth) + katalog
     * & stok produk → bangun prompt → simpan AiJob (pending) → dispatch
     * ProcessAiJob → balas 202 + job_id.
     *
     * @param Request $request Body: { query: string, max 500 }
     * @return JsonResponse 202 + job_id, atau 429 limit_reached
     */
    public function query(Request $request): JsonResponse
    {
        if (! $this->checkAndIncrementUsage()) {
            return $this->limitReachedResponse();
        }

        $validated = $request->validate([
            'query' => ['required', 'string', 'max:500'],
        ]);

        $tenantId = $request->user()->tenant_id;

        // ===== PENJUALAN PER PERIODE, supaya AI tidak salah kira periode =====
        // Sebelumnya cuma data bulan ini yang dikirim, jadi pertanyaan "minggu ini"
        // atau "hari ini" tetap dijawab pakai angka bulanan. Sekarang kita hitung
        // ketiganya sekaligus dan biarkan AI pilih sesuai kata dalam pertanyaan user.
        // CATATAN: Transaction tidak punya tenant_id, isolasi tenant wajib manual
        // via whereHas('order', tenant_id), sama seperti di ReportController.
        $periods = [
            'hari_ini'   => [BusinessTime::now()->startOfDay()->utc(), BusinessTime::now()->endOfDay()->utc()],
            'minggu_ini' => [BusinessTime::now()->startOfWeek()->utc(), BusinessTime::now()->endOfWeek()->utc()],
            'bulan_ini'  => [BusinessTime::now()->startOfMonth()->utc(), BusinessTime::now()->endOfMonth()->utc()],
        ];

        $penjualanPerPeriode = [];
        foreach ($periods as $label => [$start, $end]) {
            // Sama dengan ReportController::sales(): tanpa PPN, tanpa order void
            $sales = Transaction::join('orders', 'transactions.order_id', '=', 'orders.id')
                ->where('transactions.status', 'settlement')
                ->where('orders.status', 'paid')
                ->when($tenantId, fn($q) => $q->where('orders.tenant_id', $tenantId))
                ->whereBetween('transactions.paid_at', [$start, $end])
                ->selectRaw('COALESCE(SUM(orders.total - orders.tax), 0) as revenue, COALESCE(SUM(orders.tax), 0) as tax, COALESCE(SUM(orders.discount), 0) as discount')
                ->first();
            $revenue = (float) $sales->revenue;

            $items = OrderItem::join('orders', 'order_items.order_id', '=', 'orders.id')
                ->where(Order::settledIn([$start, $end]))
                ->when($tenantId, fn($q) => $q->where('orders.tenant_id', $tenantId))
                ->selectRaw('COALESCE(SUM(order_items.quantity * order_items.cost), 0) as cogs,
                    SUM(CASE WHEN order_items.cost IS NULL THEN 1 ELSE 0 END) as without_cost')
                ->first();
            $profit = $revenue - (float) $items->cogs;

            $orders = Order::where(Order::settledIn([$start, $end]))->count();
            // ↑ Order punya TenantScope → filter tenant otomatis di global scope
            // (berbeda dengan Transaction yang harus di-whereHas manual di atas).

            $penjualanPerPeriode[$label] = [
                'total_revenue' => 'Rp ' . number_format($revenue, 0, ',', '.'),
                'total_orders'  => $orders,
                'ppn_dipungut'  => 'Rp ' . number_format((float) $sales->tax, 0, ',', '.'),
                'total_diskon'  => 'Rp ' . number_format((float) $sales->discount, 0, ',', '.'),
                'total_modal'   => 'Rp ' . number_format((float) $items->cogs, 0, ',', '.'),
                'laba_kotor'    => 'Rp ' . number_format($profit, 0, ',', '.'),
                'margin_persen' => $revenue > 0 ? round($profit / $revenue * 100, 1) : 0,
                'item_tanpa_data_modal' => (int) $items->without_cost,
            ];
        }

        $topProducts = OrderItem::join('orders', 'order_items.order_id', '=', 'orders.id')
            ->join('products', 'order_items.product_id', '=', 'products.id')
            ->where(Order::settledIn($periods['bulan_ini']))
            ->when($tenantId, fn($q) => $q->where('orders.tenant_id', $tenantId))
            ->selectRaw('
                products.name,
                products.sku,
                SUM(order_items.quantity) as total_terjual,
                SUM(order_items.subtotal) as penjualan_kotor_sebelum_diskon
            ')
            ->groupBy('products.name', 'products.sku')
            ->orderByDesc('total_terjual')
            ->limit(10)
            ->get();

        // ===== KATALOG PRODUK & STOK, supaya pertanyaan stok/produk juga
        // bisa dijawab dari chat utama, tidak perlu endpoint terpisah =====
        $catalog = Product::with('category')
            ->where('is_active', true)
            ->get()
            ->map(fn($p) => [
                'nama'     => $p->name,
                'sku'      => $p->sku,
                'kategori' => $p->category?->name,
                'harga'    => 'Rp ' . number_format($p->price, 0, ',', '.'),
                'stok'     => $p->stock,
                'status_stok' => $p->isLowStock() ? 'MENIPIS' : 'Normal',
            ]);

        $salesData = [
            'tanggal_sekarang'          => BusinessTime::now()->locale('id')->isoFormat('dddd, D MMMM YYYY'),
            'penjualan_per_periode'     => $penjualanPerPeriode,
            'produk_terlaris_bulan_ini' => $topProducts->toArray(),
            'katalog_dan_stok_produk'   => $catalog->toArray(),
        ];

        if (DebtPayment::available()) {
            $salesData['piutang_kasbon_belum_dibayar'] = 'Rp ' . number_format(
                Order::kasbon()->sum('total')
                    - DebtPayment::whereIn('order_id', Order::kasbon()->select('orders.id'))->sum('amount'),
                0, ',', '.'
            );
        }

        $systemPrompt = $this->groq->buildSalesPrompt($salesData);

        // ===== SUBMIT KE QUEUE (async) =====
        // Prompt di-build DI SINI (masih konteks request + isolasi tenant),
        // job worker hanya memanggil LLM lalu menulis hasil ke ai_jobs.
        $aiJob = AiJob::create([
            'user_id'   => $request->user()->id,
            'tenant_id' => $tenantId,
            'type'      => 'sales_analysis',
            'query'     => $validated['query'],
            'prompt'    => $systemPrompt,
            'status'    => 'pending',
        ]);

        ProcessAiJob::dispatch($aiJob->id);

        $usage = $this->usagePayload();

        return response()->json([
            'message' => 'Analisis AI diproses. Poll status via GET /ai/jobs/{id}.',
            'job_id'  => $aiJob->id,
            'status'  => 'pending',
            'usage'   => $usage,
        ], 202);
    }

    // =============================================================
    // JOB STATUS, polling hasil AI yang diproses async
    // GET /api/ai/jobs/{id}
    // =============================================================
    /**
     * Status job AI untuk polling frontend.
     * Hanya pemilik job (atau developer) yang boleh melihat.
     *
     * @param Request $request
     * @param int     $id     ID AiJob
     * @return JsonResponse Status + hasil (kalau completed) / error (kalau failed)
     */
    public function jobStatus(Request $request, int $id): JsonResponse
    {
        $job = AiJob::find($id);

        if (! $job) {
            return response()->json(['message' => 'Pekerjaan tidak ditemukan.'], 404);
        }

        // Hanya pemilik job (atau developer) yang boleh melihat statusnya
        $user = $request->user();
        if ($job->user_id !== $user->id && $user->role !== 'developer') {
            return response()->json(['message' => 'Akses ditolak.'], 403);
        }

        $data = [
            'job_id' => $job->id,
            'status' => $job->status,
        ];

        if ($job->status === 'completed') {
            $data['data'] = ['response' => $job->response];
            // Info teknis bukan urusan pemilik toko
            if ($user->role === 'developer') {
                $data['data'] += [
                    'tokens_used' => $job->tokens_used,
                    'provider'    => $job->provider,
                    'model'       => $job->model,
                ];
            }
            $data['usage'] = $this->usagePayload();
        } elseif ($job->status === 'failed') {
            $data['error'] = 'AI sedang tidak tersedia. Coba beberapa saat lagi.';
        }

        return response()->json([
            'message' => 'Status pekerjaan AI.',
            'data'    => $data,
        ], 200);
    }

    // =============================================================
    // PREDICT STOCK
    // POST /api/ai/predict-stock
    // =============================================================
    /**
     * Prediksi stok berbasis penjualan 30 hari terakhir.
     * Data per produk: stok, alert, terjual 30 hari, estimasi habis.
     *
     * @param Request $request Body: { query: string, max 500 }
     * @return JsonResponse 202 + job_id, atau 429 limit_reached
     */
    public function predictStock(Request $request): JsonResponse
    {
        if (! $this->checkAndIncrementUsage()) {
            return $this->limitReachedResponse();
        }

        $validated = $request->validate([
            'query' => ['required', 'string', 'max:500'],
        ]);

        $tenantId = $request->user()->tenant_id;

        $products = Product::withCount([
            'orderItems as total_sold_30_days' => function ($q) use ($tenantId) {
                $q->join('orders', 'order_items.order_id', '=', 'orders.id')
                    ->where('orders.status', 'paid')
                    ->when($tenantId, fn($o) => $o->where('orders.tenant_id', $tenantId))
                    ->where('orders.created_at', '>=', now()->subDays(30));
            }
        ])
            ->get()
            ->map(fn($p) => [
                'nama'              => $p->name,
                'stok_sekarang'     => $p->stock,
                'batas_alert'       => $p->stock_alert,
                'terjual_30_hari'   => $p->total_sold_30_days ?? 0,
                'rata_per_hari'     => round(($p->total_sold_30_days ?? 0) / 30, 2),
                'estimasi_habis'    => ($p->total_sold_30_days ?? 0) > 0
                    ? round($p->stock / (($p->total_sold_30_days ?? 1) / 30)) . ' hari lagi'
                    : 'Tidak ada data penjualan',
                'status'            => $p->stock <= $p->stock_alert ? 'MENIPIS' : 'Normal',
            ]);

        $stockData = [
            'tanggal_analisis' => now()->wib()->format('d M Y'),
            'data_produk'      => $products->toArray(),
        ];

        $systemPrompt = $this->groq->buildStockPrompt($stockData);

        $aiJob = AiJob::create([
            'user_id'   => $request->user()->id,
            'tenant_id' => $tenantId,
            'type'      => 'stock_prediction',
            'query'     => $validated['query'],
            'prompt'    => $systemPrompt,
            'status'    => 'pending',
        ]);

        ProcessAiJob::dispatch($aiJob->id);

        $usage = $this->usagePayload();

        return response()->json([
            'message' => 'Prediksi stok AI diproses. Poll status via GET /ai/jobs/{id}.',
            'job_id'  => $aiJob->id,
            'status'  => 'pending',
            'usage'   => $usage,
        ], 202);
    }

    // =============================================================
    // RECOMMEND
    // POST /api/ai/recommend
    // =============================================================
    /**
     * Rekomendasi produk via analisis pola pembelian (market basket).
     * Produk yang sering dibeli bersama diorder yang sama difrekuensikan,
     * opsional difilter ke satu product_id.
     *
     * @param Request $request Body: { query: string, product_id?: int }
     * @return JsonResponse 202 + job_id, atau 429 limit_reached
     */
    public function recommend(Request $request): JsonResponse
    {
        if (! $this->checkAndIncrementUsage()) {
            return $this->limitReachedResponse();
        }

        $validated = $request->validate([
            'query'      => ['required', 'string', 'max:500'],
            'product_id' => ['nullable', 'exists:products,id'],
        ]);

        $tenantId = $request->user()->tenant_id;

        $patterns = DB::table('order_items as a')
            ->join('order_items as b', function ($join) {
                $join->on('a.order_id', '=', 'b.order_id')
                     ->whereColumn('a.product_id', '!=', 'b.product_id');
            })
            ->join('products as pa', 'a.product_id', '=', 'pa.id')
            ->join('products as pb', 'b.product_id', '=', 'pb.id')
            ->join('orders', 'a.order_id', '=', 'orders.id')
            ->where('orders.status', 'paid')
            ->when($tenantId, fn($q) => $q->where('orders.tenant_id', $tenantId))
            ->when($request->filled('product_id'), function ($q) use ($request) {
                $q->where('a.product_id', $request->product_id);
            })
            ->selectRaw('
                pa.name as produk_a,
                pb.name as produk_b,
                COUNT(*) as frekuensi
            ')
            ->groupBy('pa.name', 'pb.name')
            ->orderByDesc('frekuensi')
            ->limit(15)
            ->get();

        $transactionData = [
            'tanggal_analisis' => now()->wib()->format('d M Y'),
            'pola_pembelian'   => $patterns->toArray(),
            'keterangan'       => 'frekuensi = berapa kali kedua produk dibeli dalam order yang sama',
        ];

        $systemPrompt = $this->groq->buildRecommendationPrompt($transactionData);

        $aiJob = AiJob::create([
            'user_id'   => $request->user()->id,
            'tenant_id' => $tenantId,
            'type'      => 'recommendation',
            'query'     => $validated['query'],
            'prompt'    => $systemPrompt,
            'status'    => 'pending',
        ]);

        ProcessAiJob::dispatch($aiJob->id);

        $usage = $this->usagePayload();

        return response()->json([
            'message' => 'Rekomendasi AI diproses. Poll status via GET /ai/jobs/{id}.',
            'job_id'  => $aiJob->id,
            'status'  => 'pending',
            'usage'   => $usage,
        ], 202);
    }

    // =============================================================
    // LOGS, riwayat query AI
    // GET /api/ai/logs
    // =============================================================
    /**
     * Riwayat query AI (pagination 20), hanya user dalam tenant sendiri
     * (developer melihat semua tenant). Eager load user → tanpa N+1.
     *
     * @return JsonResponse Daftar log + meta pagination
     */
    public function logs(): JsonResponse
    {
        $tenantId = auth()->user()->tenant_id;

        $logs = AiQueryLog::with('user')
            ->whereHas('user', fn($q) => $q
                ->where('role', '!=', 'developer')
                ->when($tenantId, fn($u) => $u->where('tenant_id', $tenantId)))
            ->latest()
            ->paginate(20);

        return response()->json([
            'message' => 'Log AI berhasil diambil.',
            'data'    => $logs->map(fn($log) => [
                'id'          => $log->id,
                'type'        => $log->type,
                'query'       => $log->query,
                'response'    => $log->response,
                'tokens_used' => $log->tokens_used,
                'provider'    => $log->provider,
                'user'        => $log->user->name,
                'created_at'  => $log->created_at->wib()->format('d M Y H:i'),
            ]),
            'meta' => [
                'current_page' => $logs->currentPage(),
                'total'        => $logs->total(),
                'last_page'    => $logs->lastPage(),
            ],
        ], 200);
    }

    // =============================================================
    // STATS, ringkasan monitoring untuk admin
    // GET /api/ai/stats
    // =============================================================
    /**
     * Statistik pemakaian AI untuk halaman monitoring: summary harian/
     * mingguan/bulanan, per tipe, per provider, per user, dan tren 7 hari.
     * Scope tenant di-bind lewat $scopeFn (whereHas user non-developer).
     *
     * @return JsonResponse summary + breakdown + config limit
     */
    public function stats(): JsonResponse
    {
        $today      = today();
        $weekStart  = now()->startOfWeek();
        $monthStart = now()->startOfMonth();
        $limit      = $this->monthlyLimit();
        $tokenAlert = config('ai.token_alert_threshold', 50000);

        // Admin hanya melihat data user dalam tenant-nya sendiri;
        // developer (tenant_id null) melihat semua tenant.
        $tenantId = request()->user()->tenant_id;
        $scopeFn  = function ($q) use ($tenantId) {
            $q->whereHas('user', function ($u) use ($tenantId) {
                $u->where('role', '!=', 'developer');
                if ($tenantId) {
                    $u->where('tenant_id', $tenantId);
                }
            });
        };

        $todayTokens = AiQueryLog::whereDate('created_at', $today)->tap($scopeFn)->sum('tokens_used');

        // ===== SUMMARY: hari ini / minggu ini / bulan ini =====
        $summary = [
            'today' => [
                'requests'         => AiQueryLog::whereDate('created_at', $today)->tap($scopeFn)->count(),
                'tokens'           => $todayTokens,
                'active_users'     => AiChatUsage::whereDate('usage_date', BusinessTime::today())->tap($scopeFn)->count(),
                'high_token_usage' => $todayTokens >= $tokenAlert,
            ],
            'week' => [
                'requests' => AiQueryLog::where('created_at', '>=', $weekStart)->tap($scopeFn)->count(),
                'tokens'   => AiQueryLog::where('created_at', '>=', $weekStart)->tap($scopeFn)->sum('tokens_used'),
            ],
            'month' => [
                'requests' => AiQueryLog::where('created_at', '>=', $monthStart)->tap($scopeFn)->count(),
                'tokens'   => AiQueryLog::where('created_at', '>=', $monthStart)->tap($scopeFn)->sum('tokens_used'),
            ],
        ];

        // ===== PEMAKAIAN PER TIPE ENDPOINT (hari ini) =====
        $byType = AiQueryLog::whereDate('created_at', $today)
            ->tap($scopeFn)
            ->selectRaw('type, COUNT(*) as count, SUM(tokens_used) as tokens')
            ->groupBy('type')
            ->get()
            ->map(fn($r) => [
                'type'   => $r->type,
                'count'  => (int) $r->count,
                'tokens' => (int) $r->tokens,
            ]);

        // ===== PEMAKAIAN PER PROVIDER LLM (hari ini) =====
        $byProvider = AiQueryLog::whereDate('created_at', $today)
            ->whereNotNull('provider')
            ->tap($scopeFn)
            ->selectRaw('provider, COUNT(*) as count')
            ->groupBy('provider')
            ->get()
            ->map(fn($r) => ['provider' => $r->provider, 'count' => (int) $r->count]);

        // ===== PEMAKAIAN PER USER (hari ini), untuk tabel monitoring =====
        // Pro/Enterprise memakai kuota HARIAN → used = pemakaian hari ini;
        // Free memakai kuota BULANAN → used = total sejak awal bulan.
        $usersToday = AiChatUsage::with('user')
            ->whereDate('usage_date', BusinessTime::today())
            ->tap($scopeFn)
            ->orderByDesc('count')
            ->get()
            ->map(function ($u) {
                // Pro/Enterprise memakai kuota HARIAN → used = pemakaian hari ini;
                // Free memakai kuota BULANAN → used = total sejak awal bulan.
                $isDailyPlan = $u->user && $this->dailyLimitFor($u->user) !== null;
                $used        = $u->user && ! $isDailyPlan
                    ? (int) AiChatUsage::where('user_id', $u->user_id)
                        ->whereDate('usage_date', '>=', BusinessTime::now()->startOfMonth()->toDateString())
                        ->sum('count')
                    : (int) $u->count;
                $userLimit   = $u->user ? $this->limitForUser($u->user) : null;
                $used        = $userLimit === null ? $used : min($used, $userLimit);
                $remaining   = $userLimit === null ? null : max(0, $userLimit - $used);

                return [
                    'user'       => $u->user->name ?? 'Unknown',
                    'period'     => $isDailyPlan ? 'daily' : 'monthly',
                    'used'       => $used,
                    'remaining'  => $remaining,
                    'limit'      => $userLimit,
                    'pct'        => $userLimit > 0 ? round($used / $userLimit * 100) : null,
                    'near_limit' => $userLimit !== null && ($userLimit - $used) <= (int) ceil($userLimit * $this->warningThresholdPct() / 100),
                ];
            });

        // ===== TREN 7 HARI TERAKHIR (untuk grafik) =====
        // DATE(created_at) portabel MySQL & SQLite; label di-format di PHP.
        $dailyTrend = AiQueryLog::where('created_at', '>=', now()->subDays(6)->startOfDay())
            ->tap($scopeFn)
            ->selectRaw('DATE(created_at) as date, COUNT(*) as requests, SUM(tokens_used) as tokens')
            ->groupBy('date')
            ->orderBy('date')
            ->get()
            ->map(fn($r) => [
                'date'     => $r->date,
                'requests' => (int) $r->requests,
                'tokens'   => (int) $r->tokens,
            ]);

        return response()->json([
            'summary'     => $summary,
            'by_type'     => $byType,
            'by_provider' => $byProvider,
            'users_today' => $usersToday,
            'daily_trend' => $dailyTrend,
            'config'      => [
                'free_monthly_limit'   => (int) config('ai.free_monthly_limit', 5),
                'warning_threshold_pct' => $this->warningThresholdPct(),
                'token_alert_threshold' => $tokenAlert,
            ],
        ], 200);
    }

    // =============================================================
    // PRIVATE HELPERS
    // =============================================================

    /**
     * Cek kuota AI (harian & bulanan) lalu increment pemakaian, atomik.
     *
     * Alur: lock baris usage hari ini (lockForUpdate) → baca pemakaian terkini
     * → lapis 1 cek kuota harian (Pro/Enterprise), lapis 2 kuota bulanan
     * (Free) → kalau masih tersisa, increment count dan return true.
     *
     * @return bool true = kuota masih ada & sudah dicatat, false = limit tercapai
     */
    private function checkAndIncrementUsage(): bool
    {
        $dailyLimit   = $this->dailyLimit();
        $monthlyLimit = $this->monthlyLimit();
        $userId       = request()->user()->id;

        // Semua cek & increment dibungkus DB::transaction + lockForUpdate:
        // request paralel mengantri di baris usage hari ini, jadi dua request
        // tidak bisa sama-sama lolos cek kuota (sebelumnya bisa tembus limit
        // dan kadang kena error unique violation saat bikin baris bersamaan).
        return DB::transaction(function () use ($userId, $dailyLimit, $monthlyLimit) {
            $usage = AiChatUsage::where('user_id', $userId)
                ->whereDate('usage_date', BusinessTime::today())
                ->lockForUpdate()
                ->first();

            if (! $usage) {
                try {
                    $usage = AiChatUsage::create([
                        'user_id'    => $userId,
                        'usage_date' => BusinessTime::today(),
                        'count'      => 0,
                    ]);
                } catch (\Illuminate\Database\UniqueConstraintViolationException $e) {
                    // Request paralel lebih dulu bikin barisnya → ambil & lock lagi
                    $usage = AiChatUsage::where('user_id', $userId)
                        ->whereDate('usage_date', BusinessTime::today())
                        ->lockForUpdate()
                        ->firstOrFail();
                }
            }

            // Baca ulang setelah lock, pemakaian paling baru ikut terhitung
            $todayUsed = (int) $usage->count;
            $monthUsed = (int) AiChatUsage::where('user_id', $userId)
                ->whereDate('usage_date', '>=', BusinessTime::now()->startOfMonth()->toDateString())
                ->sum('count');

            // Lapis 1: kuota HARIAN (Pro/Enterprise). Free tidak dibatasi per hari.
            if ($dailyLimit !== null && $todayUsed >= $dailyLimit) {
                return false;
            }

            // Lapis 2: kuota BULANAN (Free = 5/bulan). Pro/Enterprise tak terbatas.
            if ($monthlyLimit !== null && $monthUsed >= $monthlyLimit) {
                return false;
            }

            $usage->increment('count');
            return true;
        });
    }

    /** Total prompt yang terpakai bulan ini (menjumlah semua baris usage harian). */
    private function currentUsage(): int
    {
        return (int) (AiChatUsage::where('user_id', request()->user()->id)
            ->whereDate('usage_date', '>=', BusinessTime::now()->startOfMonth()->toDateString())
            ->sum('count') ?? 0);
    }

    /** Total prompt yang terpakai HARI INI (semua tipe endpoint AI). */
    private function todayUsage(): int
    {
        return (int) (AiChatUsage::where('user_id', request()->user()->id)
            ->whereDate('usage_date', BusinessTime::today())
            ->sum('count') ?? 0);
    }

    /** Payload kuota yang dikirim ke frontend setelah sebuah query sukses. */
    private function usagePayload(): array
    {
        $dailyLimit = $this->dailyLimit();
        $limit      = $dailyLimit ?? $this->monthlyLimit();
        $used       = $dailyLimit !== null ? $this->todayUsage() : $this->currentUsage();
        // Pemakaian bisa melebihi limit (mis. turun dari Pro ke Free): tampilkan maksimal limit
        $used       = $limit === null ? $used : min($used, $limit);
        $remaining  = $limit === null ? null : max(0, $limit - $used);
        $warningAt  = $limit === null ? 0 : (int) ceil($limit * $this->warningThresholdPct() / 100);

        return [
            'period'    => $dailyLimit !== null ? 'daily' : 'monthly',
            'used'      => $used,
            'remaining' => $remaining,
            'limit'     => $limit,
            'warning'   => $remaining !== null && $remaining > 0 && $remaining <= $warningAt,
        ];
    }

    /**
     * Response 429 standar saat kuota habis (limit_reached = true).
     * Pesan dibedakan: kuota harian (Pro/Enterprise) vs bulanan (FREE).
     *
     * @return JsonResponse 429 { message, limit_reached: true }
     */
    private function limitReachedResponse(): JsonResponse
    {
        $dailyLimit = $this->dailyLimit();

        $message = match (true) {
            $dailyLimit === null => 'Kuota AI bulanan untuk paket FREE sudah habis. Upgrade ke Pro untuk jatah AI lebih besar.',
            $this->getEffectivePlan(request()->user()) === 'enterprise' => 'Kuota harian AI sudah habis. Coba lagi besok.',
            default => 'Kuota harian AI sudah habis. Coba lagi besok, atau upgrade paket Enterprise untuk jatah lebih besar.',
        };

        return response()->json([
            'message'       => $message,
            'limit_reached' => true,
        ], 429);
    }
}
