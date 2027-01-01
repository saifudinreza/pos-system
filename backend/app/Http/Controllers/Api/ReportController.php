<?php

namespace App\Http\Controllers\Api;

use App\Support\BusinessTime;
use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Models\Product;
use App\Models\Transaction;
use App\Models\OrderItem;
use App\Services\ForecastService;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Barryvdh\DomPDF\Facade\Pdf;
use Maatwebsite\Excel\Facades\Excel;
use App\Exports\SalesReportExport;

/**
 * ReportController, laporan penjualan, stok, forecast, dan export PDF/Excel.
 *
 * - Transaction TIDAK punya tenant_id → semua query transaksi wajib filter
 *   manual via whereHas('order', tenant_id) (kecuali Order/Product yang
 *   otomatis oleh TenantScope).
 * - Query agregat & chart portabel MySQL/SQLite: label diformat di PHP via
 *   Carbon, bukan DATE_FORMAT/MONTHNAME.
 * - Export PDF/Excel hanya untuk Pro & Enterprise (free → 403 plan_required).
 */
class ReportController extends Controller
{
    // =============================================================
    // FORECAST, prediksi penjualan 7 hari ke depan (deterministik)
    // GET /api/reports/forecast
    // =============================================================
    /**
     * Prediksi penjualan 7 hari ke depan (deterministik, tanpa LLM),
     * dihitung ForecastService dari rata-rata per hari-of-week 35 hari lalu.
     *
     * @param Request $request Request ber-autentikasi
     * @return JsonResponse { message, data: hasil forecast }
     */
    public function forecast(Request $request): JsonResponse
    {
        $tenantId = $request->user()->tenant_id;

        return response()->json([
            'message' => 'Forecast penjualan berhasil dihitung.',
            'data'    => ForecastService::forecastForTenant($tenantId),
        ], 200);
    }

    // =============================================================
    // SALES REPORT, laporan penjualan
    // GET /api/reports/sales
    // GET /api/reports/sales?period=daily
    // GET /api/reports/sales?period=monthly&year=2026
    // GET /api/reports/sales?date_from=2026-01-01&date_to=2026-05-31
    // =============================================================
    /**
     * Laporan penjualan lengkap: summary (revenue/COGS/profit), chart data
     * harian/bulanan, top 10 produk, transaksi terbaru, breakdown metode
     * pembayaran.
     *
     * Bagian: (1) rentang tanggal, (2) summary card, (3) COGS & profit,
     * (4) chart data, (5) top products, (6) recent transactions.
     *
     * @param Request $request Query: period? (daily|monthly), year?, date_from?, date_to?
     * @return JsonResponse { message, data: { period, date_from, date_to, summary, chart_data, top_products, recent_transactions, payment_breakdown } }
     */
    public function sales(Request $request): JsonResponse
    {
        $period    = $request->get('period', 'daily');
        $tenantId  = $request->user()->tenant_id;

        if ($period === 'monthly') {
            $year = (int) $request->get('year', BusinessTime::now()->year);
            $dateFrom = "$year-01-01";
            $dateTo   = "$year-12-31";
        } else {
            $dateFrom  = $request->get('date_from', BusinessTime::now()->startOfMonth()->toDateString());
            $dateTo    = $request->get('date_to', BusinessTime::today());
        }
        $range = BusinessTime::range($dateFrom, $dateTo);

        // Pembayaran lunas dari order yang TIDAK di-void. Pendapatan = total
        // dikurangi PPN, karena PPN titipan negara, bukan milik toko.
        $net     = '(orders.total - orders.tax)';
        $settled = fn() => Transaction::join('orders', 'transactions.order_id', '=', 'orders.id')
            ->where('transactions.status', 'settlement')
            ->where('orders.status', 'paid')
            ->when($tenantId, fn($q) => $q->where('orders.tenant_id', $tenantId))
            ->whereBetween('transactions.paid_at', $range);

        // ===== SUMMARY CARD =====
        $summary = $settled()
            ->selectRaw("
                COUNT(*) as total_transactions,
                SUM({$net}) as total_revenue,
                SUM(orders.tax) as total_tax,
                SUM(orders.discount) as total_discount,
                SUM(transactions.amount) as total_received,
                AVG({$net}) as avg_transaction
            ")
            ->first();

        $orderTotals = Order::where(Order::settledIn($range))
            // customer_id = pembeli (dari nomor HP). user_id adalah kasir.
            ->selectRaw('COUNT(*) as total_orders, COUNT(DISTINCT customer_id) as total_customers')
            ->first();
        $totalOrders    = (int) $orderTotals->total_orders;
        $totalCustomers = (int) $orderTotals->total_customers;

        // ===== COGS & PROFIT =====
        // Modal terjual = jumlah item × harga modal saat transaksi (snapshot).
        // Item tanpa cost (produk lama / belum diisi) dihitung 0.
        $itemTotals = OrderItem::join('orders', 'order_items.order_id', '=', 'orders.id')
            ->where(Order::settledIn($range))
            ->when($tenantId, fn($q) => $q->where('orders.tenant_id', $tenantId))
            ->selectRaw('
                COALESCE(SUM(order_items.quantity), 0) as items,
                COALESCE(SUM(order_items.quantity * order_items.cost), 0) as cogs
            ')
            ->first();
        $totalItems = $itemTotals->items;
        $totalCogs  = $itemTotals->cogs;

        $totalRevenue = (float) ($summary->total_revenue ?? 0);
        $grossProfit  = $totalRevenue - (float) $totalCogs;
        $profitMargin = $totalRevenue > 0 ? (float) round(($grossProfit / $totalRevenue) * 100, 1) : 0.0;

        $paymentBreakdown = $settled()
            ->selectRaw("COALESCE(transactions.payment_method, 'other') as method, COUNT(*) as total_count, SUM(transactions.amount) as total_amount")
            ->groupBy('method')
            ->get()
            ->map(fn($t) => [
                'method' => $t->method,
                'count'  => (int) $t->total_count,
                'total'  => (float) $t->total_amount,
            ])
            ->values();

        // ===== CHART DATA, penjualan per periode =====
        // Label & bulan diformat di PHP (bukan SQL) supaya query portabel
        // (SQLite tidak punya DATE_FORMAT/MONTHNAME/MONTH, aturan CLAUDE.md point 9).
        if ($period === 'monthly') {
            // $year sudah di-set di awal method (rentang tanggal bulanan)
            // Ambil semua transaksi settlement di tahun itu, lalu kelompokkan
            // per bulan di PHP via Carbon, outputnya identik dengan GROUP BY SQL.
            $chartData = $settled()
                ->selectRaw("transactions.paid_at, {$net} as amount")
                ->get()
                ->groupBy(fn($t) => (int) $t->paid_at->wib()->month)
                ->map(fn($rows, $month) => [
                    'period'             => $month,
                    'label'              => \Illuminate\Support\Carbon::create()->month($month)->translatedFormat('F'),
                    'total_transactions' => $rows->count(),
                    'total_revenue'      => (float) $rows->sum('amount'),
                ])
                ->sortKeys()
                ->values();
        } else {
            $chartData = $settled()
                ->selectRaw(BusinessTime::dateSql('transactions.paid_at') . " as period,
                    COUNT(*) as total_transactions,
                    SUM({$net}) as total_revenue
                ")
                ->groupBy('period')
                ->orderBy('period')
                ->get()
                ->map(fn($r) => [
                    'period'             => $r->period,
                    'label'              => \Illuminate\Support\Carbon::parse($r->period)->format('d M'),
                    'total_transactions' => (int) $r->total_transactions,
                    'total_revenue'      => (float) $r->total_revenue,
                ]);
        }

        // ===== TOP PRODUCTS, produk terlaris =====
        $topProducts = OrderItem::join('orders', 'order_items.order_id', '=', 'orders.id')
            ->join('products', 'order_items.product_id', '=', 'products.id')
            ->where(Order::settledIn($range))
            ->when($tenantId, fn($q) => $q->where('orders.tenant_id', $tenantId))
            ->selectRaw('
                products.id,
                products.name,
                products.sku,
                SUM(order_items.quantity) as total_quantity,
                SUM(order_items.subtotal) as total_revenue,
                COALESCE(SUM(order_items.quantity * order_items.cost), 0) as total_cogs
            ')
            ->groupBy('products.id', 'products.name', 'products.sku')
            ->orderByDesc('total_quantity')
            ->limit(10)
            ->get()
            ->map(fn($p) => [
                'id'             => $p->id,
                'name'           => $p->name,
                'sku'            => $p->sku,
                'total_quantity' => (int) $p->total_quantity,
                'total_revenue'  => (float) $p->total_revenue,
                'total_cogs'     => (float) $p->total_cogs,
                // Tanpa laba per produk: total_revenue masih kotor (sebelum diskon transaksi)
            ]);

        // ===== RECENT TRANSACTIONS =====
        $recentTransactions = Transaction::with(['order.user', 'order.customer'])
            ->where('status', 'settlement')
            ->whereHas('order', fn($o) => $o->where('status', 'paid')
                ->when($tenantId, fn($q) => $q->where('tenant_id', $tenantId)))
            ->latest('paid_at')
            ->limit(10)
            ->get()
            ->map(fn($t) => [
                'order_number'   => $t->order?->order_number ?? '-',
                'customer'       => $t->order?->customerLabel() ?? '-',
                'cashier'        => $t->order?->user?->name ?? '-',
                'amount'         => $t->amount,
                'payment_method' => $t->payment_method,
                'paid_at'        => $t->paid_at->wib()->format('d M Y H:i'),
            ]);

        return response()->json([
            'message' => 'Laporan penjualan berhasil diambil.',
            'data'    => [
                'period'              => $period,
                'date_from'           => $dateFrom,
                'date_to'             => $dateTo,
                'summary'             => [
                    'total_transactions' => $summary->total_transactions ?? 0,
                    'total_revenue'      => $totalRevenue,
                    'total_tax'          => (float) ($summary->total_tax ?? 0),
                    // Sudah dipotong dari total_revenue; top_products masih kotor
                    'total_discount'     => (float) ($summary->total_discount ?? 0),
                    'total_received'     => (float) ($summary->total_received ?? 0),
                    'avg_transaction'    => round($summary->avg_transaction ?? 0, 2),
                    'total_orders'       => $totalOrders,
                    'total_items'        => (int) $totalItems,
                    'total_customers'    => $totalCustomers,
                    'total_cogs'         => round((float) $totalCogs, 2),
                    'gross_profit'       => round($grossProfit, 2),
                    'profit_margin'      => $profitMargin,
                ],
                'chart_data'          => $chartData,
                'top_products'        => $topProducts,
                'recent_transactions' => $recentTransactions,
                'payment_breakdown'   => $paymentBreakdown,
            ],
        ], 200);
    }

    // =============================================================
    // STOCK REPORT, laporan stok produk
    // GET /api/reports/stock
    // GET /api/reports/stock?category_id=1&low_stock=true
    // =============================================================
    /**
     * Laporan stok: daftar produk (urut stok menaik) + total terjual +
     * summary stok (low stock, out of stock, nilai stok). Eager load category
     * + withCount penjualan → tanpa N+1.
     *
     * @param Request $request Query: category_id?, low_stock?
     * @return JsonResponse { message, data: { summary, products } }
     */
    public function stock(Request $request): JsonResponse
    {
        $query = Product::with('category')
            ->withCount([
                'orderItems as total_sold' => function ($q) {
                    $q->join('orders', 'order_items.order_id', '=', 'orders.id')
                        ->where('orders.status', 'paid');
                }
                // ↑ Hitung total terjual dari order yang sudah paid
            ]);

        // ----- FILTER KATEGORI -----
        if ($request->filled('category_id')) {
            $query->where('category_id', $request->category_id);
        }

        // ----- FILTER STOK MENIPIS -----
        if ($request->boolean('low_stock')) {
            $query->whereColumn('stock', '<=', 'stock_alert');
            // ↑ Tampilkan hanya produk yang stoknya sudah mepet
        }

        $products = $query->orderBy('stock', 'asc')->get();
        // ↑ Urutkan dari stok paling sedikit
        // Supaya produk yang mau habis muncul di atas

        // Summary stok
        $summary = [
            'total_products'     => $products->count(),
            'low_stock_count'    => $products->filter(fn($p) => $p->isLowStock())->count(),
            // ↑ Berapa produk yang stoknya sudah di bawah alert
            'out_of_stock_count' => $products->filter(fn($p) => $p->stock === 0)->count(),
            // ↑ Berapa produk yang stoknya 0
            'total_stock_value'  => $products->sum(fn($p) => max(0, $p->stock) * (float) $p->cost),
            // ↑ Nilai stok = stok × harga modal. Produk tanpa modal dihitung 0,
            //   jumlahnya dikirim supaya pemilik tahu angkanya belum lengkap.
            'without_cost_count' => $products->filter(fn($p) => $p->cost === null)->count(),
        ];

        return response()->json([
            'message' => 'Laporan stok berhasil diambil.',
            'data'    => [
                'summary'  => $summary,
                'products' => $products->map(fn($p) => [
                    'id'           => $p->id,
                    'name'         => $p->name,
                    'sku'          => $p->sku,
                    'category'     => $p->category->name,
                    'stock'        => $p->stock,
                    'stock_alert'  => $p->stock_alert,
                    'is_low_stock' => $p->isLowStock(),
                    'total_sold'   => $p->total_sold ?? 0,
                    'stock_value'  => $p->cost === null ? null : max(0, $p->stock) * (float) $p->cost,
                    // ↑ stok × modal, null kalau modalnya belum diisi
                ]),
            ],
        ], 200);
    }

    // =============================================================
    // DOWNLOAD SALES, download laporan penjualan sebagai PDF
    // GET /api/reports/sales/download?format=pdf
    // GET /api/reports/sales/download?format=excel
    // =============================================================
    /**
     * Download laporan penjualan (PDF via DomPDF / Excel via Maatwebsite).
     * Gate paket: free → 403 plan_required=pro.
     * COGS/profit per transaksi dihitung dari snapshot `order_items.cost`
     * (produk tanpa cost dihitung 0).
     *
     * @param Request $request Query: date_from?, date_to?, format? (pdf|excel)
     * @return \Symfony\Component\HttpFoundation\BinaryFileResponse Download file
     */
    public function downloadSales(Request $request)
    {
        $dateFrom = $request->get('date_from', BusinessTime::now()->startOfMonth()->toDateString());
        $dateTo   = $request->get('date_to', BusinessTime::today());
        $format   = $request->get('format', 'pdf');

        // Export PDF/Excel hanya untuk Pro & Enterprise
        if ($this->getEffectivePlan($request->user()) === 'free') {
            return response()->json([
                'message'       => 'Export laporan (PDF/Excel) hanya tersedia untuk paket Pro & Enterprise. Upgrade untuk mengaktifkannya.',
                'plan_required' => 'pro',
            ], 403);
        }

        $tenantId = $request->user()->tenant_id;

        // Ambil data untuk laporan, wajib filter tenant (Transaction tidak punya tenant_id)
        // order.items ikut di-load supaya COGS per transaksi bisa dihitung dari snapshot
        // `order_items.cost` (produk lama tanpa cost dihitung 0).
        $transactions = Transaction::with(['order.user', 'order.customer', 'order.items'])
            ->where('status', 'settlement')
            ->whereBetween('paid_at', BusinessTime::range($dateFrom, $dateTo))
            ->whereHas('order', fn($o) => $o->where('status', 'paid')
                ->when($tenantId, fn($q) => $q->where('tenant_id', $tenantId)))
            ->latest('paid_at')
            ->get();

        $transactions = $transactions->map(function ($t) {
            $cogs       = (float) $t->order?->items?->sum(fn($i) => (float) $i->quantity * (float) $i->cost) ?? 0.0;
            $net        = (float) $t->order->total - (float) $t->order->tax; // tanpa PPN
            $t->net     = $net;
            $t->cogs    = $cogs;
            $t->profit  = $net - $cogs;
            $t->margin  = $net > 0 ? round(($t->profit / $net) * 100, 1) : 0.0;
            return $t;
        });

        $totalRevenue = $transactions->sum('net');
        $totalCogs    = $transactions->sum('cogs');
        $grossProfit  = $totalRevenue - $totalCogs;
        $profitMargin = $totalRevenue > 0 ? round(($grossProfit / $totalRevenue) * 100, 1) : 0.0;

        $summary = [
            'total_revenue' => round($totalRevenue, 2),
            'total_tax'     => round($transactions->sum(fn($t) => (float) $t->order->tax), 2),
            'total_discount' => round($transactions->sum(fn($t) => (float) $t->order->discount), 2),
            'total_cogs'    => round($totalCogs, 2),
            'gross_profit'  => round($grossProfit, 2),
            'profit_margin' => $profitMargin,
        ];

        if ($format === 'excel') {
            // ===== DOWNLOAD EXCEL =====
            return Excel::download(
                new SalesReportExport($transactions, $dateFrom, $dateTo, $summary),
                'laporan-penjualan-' . $dateFrom . '-' . $dateTo . '.xlsx'
            );
        }

        // ===== DOWNLOAD PDF =====
        $pdf = Pdf::loadView('reports.sales', [
            'transactions'  => $transactions,
            'date_from'     => $dateFrom,
            'date_to'       => $dateTo,
            'summary'       => $summary,
            'generated_at'  => now()->wib()->format('d M Y H:i'),
        ])
            ->setPaper('a4', 'portrait');

        return $pdf->download('laporan-penjualan-' . $dateFrom . '-' . $dateTo . '.pdf');
        // ↑ download() = langsung trigger download di browser
        // Bukan return JSON seperti endpoint lain
    }

    // =============================================================
    // DOWNLOAD STOCK, download laporan stok sebagai PDF/Excel
    // GET /api/reports/stock/download?format=pdf
    // =============================================================
    /**
     * Download laporan stok (PDF/Excel). Gate paket: free → 403 plan_required.
     *
     * @param Request $request Query: format? (pdf|excel)
     * @return \Symfony\Component\HttpFoundation\BinaryFileResponse Download file
     */
    public function downloadStock(Request $request)
    {
        // Export PDF/Excel hanya untuk Pro & Enterprise
        if ($this->getEffectivePlan($request->user()) === 'free') {
            return response()->json([
                'message'       => 'Export laporan (PDF/Excel) hanya tersedia untuk paket Pro & Enterprise. Upgrade untuk mengaktifkannya.',
                'plan_required' => 'pro',
            ], 403);
        }

        $format   = $request->get('format', 'pdf');

        $products = Product::with('category')
            ->orderBy('stock', 'asc')
            ->get();

        if ($format === 'excel') {
            return Excel::download(
                new \App\Exports\StockReportExport($products),
                'laporan-stok-' . BusinessTime::today() . '.xlsx'
            );
        }

        $pdf = Pdf::loadView('reports.stock', [
            'products'     => $products,
            'generated_at' => now()->wib()->format('d M Y H:i'),
        ])
            ->setPaper('a4', 'portrait');

        return $pdf->download('laporan-stok-' . BusinessTime::today() . '.pdf');
    }
}
