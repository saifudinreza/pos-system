"use client";

// ============================================================
// Dashboard Page, Halaman utama setelah login
//
// Data yang ditampilkan (diambil dari beberapa endpoint):
//   - reportService.getSales({ period: "daily" }) → ringkasan & produk terlaris bulan ini
//   - reportService.getSales({ date_from, date_to }) → penjualan 7 hari terakhir
//   - reportService.getStock()                    → kondisi stok (low stock)
//   - orderService.getAll({ per_page: 10 })       → 10 transaksi terbaru
//   - reportService.getForecast()                 → prediksi penjualan 7 hari
//   - insightService.getInsights()                → wawasan AI (generate manual)
//
// Loading dipecah: data utama (summary/stok/order) satu batch,
// forecast & insight dimuat terpisah dengan state loading sendiri.
// ============================================================

import { useState, useEffect } from "react";
import { toast } from "@/stores/toastStore";
import Link from "next/link";
import {
  Banknote, Receipt, Package, TrendingUp, MonitorCheck, Plus, Sparkles, RefreshCw,
} from "lucide-react";
import StatCard         from "@/components/dashboard/StatCard";
import SalesChart       from "@/components/dashboard/SalesChart";
import TopProductsChart from "@/components/dashboard/TopProductsChart";
import NeoCard          from "@/components/ui/NeoCard";
import NeoButton            from "@/components/ui/NeoButton";
import NeoBadge             from "@/components/ui/NeoBadge";
import OnboardingChecklist  from "@/components/dashboard/OnboardingChecklist";
import shiftService         from "@/services/shiftService";
import useAuthStore         from "@/stores/authStore";
import reportService        from "@/services/reportService";
import orderService         from "@/services/orderService";
import insightService       from "@/services/insightService";
import { OPEN_AI_EVENT } from "@/lib/aiPanel";
import { formatCurrency, formatDateTime, getOrderStatusConfig, lastDays, fillDays } from "@/lib/utils";

export default function DashboardPage() {
  // ── State ──
  // summary: ringkasan penjualan bulan ini · weekly: chart 7 hari terakhir
  // topProds: 5 produk terlaris · stock: produk stok menipis
  // orders: transaksi terbaru · forecast/insights: blok AI (loading sendiri)
  const [summary,      setSummary]      = useState(null);
  const [weekly,       setWeekly]       = useState(null); // null = belum/gagal dimuat
  const [topProds,     setTopProds]     = useState([]);
  const [stock,        setStock]        = useState([]);
  const [stockSummary, setStockSummary] = useState(null);
  const [orders,       setOrders]       = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [forecast,     setForecast]     = useState(null);
  const [forecastLoading, setForecastLoading] = useState(true);
  const [insights,     setInsights]     = useState([]);
  const [insightsLoading, setInsightsLoading] = useState(true);
  const [insightsGeneratedAt, setInsightsGeneratedAt] = useState(null);
  const [insightsStale, setInsightsStale] = useState(false);
  const [generatingInsights, setGeneratingInsights] = useState(false);
  // Data untuk checklist onboarding: pernah buka shift? pernah tanya AI?
  const [hasShift, setHasShift] = useState(false);
  const [aiUsed,   setAiUsed]   = useState(false);
  const [openShift, setOpenShift] = useState(null);
  const user = useAuthStore((s) => s.user);

  const showInsights = (res) => {
    setInsights(res?.data ?? []);
    setInsightsGeneratedAt(res?.generated_at ?? null);
    setInsightsStale(Boolean(res?.is_stale));
  };

  useEffect(() => {
    /**
     * fetchAll, Ambil data dashboard utama dalam satu batch (Promise.allSettled
     * supaya satu kegagalan tidak menggagalkan yang lain). Period "daily" dikirim
     * tapi summary yang dipakai tetap ringkasan bulan berjalan dari backend.
     */
    const fetchAll = async () => {
      setLoading(true);
      try {
        const [salesRes, weekRes, stockRes, ordersRes, shiftsRes] = await Promise.allSettled([
          reportService.getSales({ period: "daily" }),
          reportService.getSales({ date_from: lastDays(7)[0], date_to: lastDays(1)[0] }),
          reportService.getStock(),
          orderService.getAll({ per_page: 10, sort: "created_at", order: "desc" }),
          shiftService.getAll({ per_page: 1 }),
        ]);

        if (shiftsRes.status === "fulfilled") {
          setHasShift((shiftsRes.value?.data ?? []).length > 0);
        }

        if (salesRes.status === "fulfilled") {
          const d = salesRes.value;
          setSummary(d?.summary ?? null);

          // Top 5 produk (fix key: total_quantity bukan total_qty)
          const tp = d?.top_products ?? [];
          setTopProds(
            tp.slice(0, 5).map((p) => ({
              name: p.name ?? "",
              qty:  p.total_quantity ?? 0,
            }))
          );

        }

        // Diambil terpisah dari ringkasan bulanan supaya awal bulan tetap 7 hari
        if (weekRes.status === "fulfilled") {
          setWeekly(fillDays(weekRes.value?.chart_data, 7));
        }

        if (stockRes.status === "fulfilled") {
          const raw          = stockRes.value?.data ?? {};
          const stockProducts = raw.products ?? stockRes.value?.data ?? [];
          setStock(stockProducts.filter((p) => p.is_low_stock));
          setStockSummary(raw.summary ?? null);
        }

        if (ordersRes.status === "fulfilled") {
          setOrders(ordersRes.value?.data ?? []);
        }
      } finally {
        setLoading(false);
      }
    };
    fetchAll();
    try { setAiUsed(window.localStorage.getItem("kasirai_ai_used") === "1"); } catch {}

    shiftService.getCurrent().then((res) => setOpenShift(res?.data ?? null)).catch(() => {});

    // Forecast & insight dimuat terpisah (punya state loading sendiri)
    reportService.getForecast()
      .then(setForecast)
      .catch(() => {})
      .finally(() => setForecastLoading(false));

    insightService.getInsights()
      .then((res) => {
        showInsights(res);
        // Insight lama diperbarui diam-diam; kalau gagal, tanda "Data lama" tetap ada
        if (res?.is_stale) {
          insightService.generateInsights({ auto: true }).then(showInsights).catch(() => {});
        }
      })
      .catch(() => {})
      .finally(() => setInsightsLoading(false));
  }, []);

  /**
   * handleGenerateInsights, Panggil POST /api/insights/generate agar AI
   * menganalisis penjualan/stok/pelanggan dan menulis wawasan baru.
   * Kalau gagal (mis. LLM offline) backend sudah punya fallback templated,
   * tapi tetap kasih notifikasi supaya user tahu.
   */
  const handleGenerateInsights = async () => {
    setGeneratingInsights(true);
    try {
      showInsights(await insightService.generateInsights());
    } catch (err) {
      toast("Gagal membuat wawasan AI. Coba lagi sebentar.", "error");
    } finally {
      setGeneratingInsights(false);
    }
  };

  // ── Checklist onboarding: status tiap langkah dari data nyata ──
  const hasProducts  = (stockSummary?.total_products ?? 0) > 0;
  const hasPaidOrder = orders.some((o) => o.status === "paid");
  const role  = user?.role ?? "kasir";
  const plan  = user?.effective_plan ?? user?.subscription_plan ?? "free";
  const hasAI = role === "developer" || role === "admin" || plan === "pro" || plan === "enterprise";
  const onboardingSteps = [
    { key: "produk", title: "Tambah produk pertama", desc: "Masukkan produk yang kamu jual beserta harga dan stoknya.", href: "/products", cta: "Tambah Produk", done: hasProducts },
    { key: "shift", title: "Buka kasir (shift)", desc: "Isi modal awal supaya kas harian terhitung rapi.", href: "/kasir", cta: "Buka Kasir", done: hasShift },
    { key: "transaksi", title: "Catat transaksi pertama", desc: "Pilih produk di kasir lalu bayar. Struk bisa dikirim ke WhatsApp pelanggan.", href: "/kasir", cta: "Ke Kasir", done: hasPaidOrder },
    ...(hasAI
      ? [{ key: "ai", title: "Coba tanya AI Assistant", desc: "Ketik pertanyaan di AI Assistant, mis. \"produk apa yang paling laku minggu ini?\"", onClick: () => window.dispatchEvent(new Event(OPEN_AI_EVENT)), cta: "Tanya AI", done: aiUsed }]
      : []),
  ];
  // Tanpa transaksi lunas, AI belum punya bahan untuk dianalisis
  const noSales = !loading && !hasPaidOrder;
  const todaySales = weekly?.at(-1);
  const outOfStock = stock.filter((p) => Number(p.stock) === 0).length;

  const today = new Date().toLocaleDateString("id-ID", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
  });

  // Placeholder bar untuk skeleton loading tabel
  const SkeletonBar = () => <div className="h-8 skeleton w-full" />;

  // ── Render: header → shift lupa ditutup → angka utama → panduan → grafik → tabel → wawasan AI → perkiraan ──
  return (
    <div className="space-y-6 page-fade [container-type:inline-size]">

      {/* ── Header ── */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-h1 text-brand-black font-grotesk">Dashboard</h2>
          <p className="text-sm text-brand-black/50 font-medium mt-0.5 capitalize">{today}</p>
        </div>
        <div className="hidden lg:flex gap-2 flex-wrap">
          <Link href="/products">
            <NeoButton size="sm" variant="primary">
              <Plus size={14} className="inline mr-1" />Produk
            </NeoButton>
          </Link>
          <Link href="/reports">
            <NeoButton size="sm" variant="secondary">
              <TrendingUp size={14} className="inline mr-1" />Laporan
            </NeoButton>
          </Link>
          <Link href="/kasir">
            <NeoButton size="sm" variant="dark">
              <MonitorCheck size={14} className="inline mr-1" />Kasir
            </NeoButton>
          </Link>
        </div>
      </div>

      {/* ── Shift lupa ditutup ── (developer melihat lintas toko, jadi dilewati) */}
      {openShift?.is_stale && role !== "developer" && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-orange-100 text-orange-900">
          <p className="text-sm font-bold">
            Shift {openShift.shift_name} yang dibuka {openShift.opened_at} oleh {openShift.user?.name ?? "-"} belum ditutup.
          </p>
          <Link href="/kasir?tutup=1" className="shrink-0">
            <NeoButton size="sm" variant="dark">Tutup shift</NeoButton>
          </Link>
        </div>
      )}

      {/* ── Angka utama: penjualan hari ini ditonjolkan, sisanya netral ── */}
      <div className="grid grid-cols-2 [@container_(min-width:720px)]:grid-cols-4 gap-3 sm:gap-4 items-stretch">
        <div className="slide-up stagger-1 h-full col-span-2 [@container_(min-width:720px)]:col-span-1">
          <StatCard
            label="Penjualan Hari Ini"
            value={loading ? "..." : todaySales ? formatCurrency(todaySales.total_revenue) : "-"}
            icon={<Banknote size={22} strokeWidth={2.5} />}
            color="yellow"
            sub="tanpa PPN"
          />
        </div>
        <div className="slide-up stagger-2 h-full">
          <StatCard
            label="Transaksi Hari Ini"
            value={loading ? "..." : todaySales ? todaySales.total_transactions : "-"}
            icon={<Receipt size={22} strokeWidth={2.5} />}
            color="white"
            sub="sudah dibayar"
          />
        </div>
        <Link href="/products?low_stock=true" className="slide-up stagger-3 h-full">
          <StatCard
            label="Stok Menipis"
            value={loading ? "..." : stock.length}
            icon={<Package size={22} strokeWidth={2.5} />}
            color="white"
            sub={stock.length === 0 ? "semua aman" : outOfStock > 0 ? `${outOfStock} sudah habis` : "perlu restok"}
          />
        </Link>
        <div className="slide-up stagger-4 h-full col-span-2 [@container_(min-width:720px)]:col-span-1">
          <StatCard
            label="Pendapatan Bulan Ini"
            value={loading ? "..." : formatCurrency(summary?.total_revenue ?? 0)}
            icon={<TrendingUp size={22} strokeWidth={2.5} />}
            color="white"
            sub={`${summary?.total_orders ?? 0} pesanan, tanpa PPN`}
          />
        </div>
      </div>

      {/* ── Panduan langkah awal (hilang otomatis kalau semua selesai) ── */}
      {!loading && <OnboardingChecklist steps={onboardingSteps} />}

      {/* ── Grafik 7 hari + produk terlaris ── */}
      <div className="grid grid-cols-1 [@container_(min-width:720px)]:grid-cols-2 gap-4 sm:gap-5">

        {/* Chart 1: Penjualan 7 Hari (Line) */}
        <NeoCard noPad className="slide-up stagger-1">
          <div className="px-5 py-4 border-b-2 border-brand-black">
            <h3 className="font-black text-sm font-grotesk">Penjualan 7 Hari</h3>
            <p className="text-xs text-brand-black/40">Tren pendapatan mingguan (tanpa PPN)</p>
          </div>
          <div className="px-3 py-4">
            {loading
              ? <div className="h-[220px] skeleton" />
              : <SalesChart data={weekly ?? []} />
            }
          </div>
        </NeoCard>

        {/* Chart 2: Top 5 Produk Terlaris (Bar) */}
        <NeoCard noPad className="slide-up stagger-2">
          <div className="px-5 py-4 border-b-2 border-brand-black">
            <h3 className="font-black text-sm font-grotesk">Top 5 Produk</h3>
            <p className="text-xs text-brand-black/40">Terlaris bulan ini</p>
          </div>
          <div className="px-3 py-4">
            {loading
              ? <div className="h-[220px] skeleton" />
              : <TopProductsChart data={topProds} />
            }
          </div>
        </NeoCard>

      </div>

      {/* ── Bottom Row: Recent Transactions + Low Stock ── */}
      <div className="grid grid-cols-1 [@container_(min-width:900px)]:grid-cols-2 gap-4 sm:gap-6">

        {/* Tabel Transaksi Terbaru */}
        <NeoCard noPad className="slide-up stagger-1">
          <div className="px-5 py-4 border-b-2 border-brand-black flex items-center justify-between">
            <h3 className="font-black text-sm sm:text-base font-grotesk">Transaksi Terbaru</h3>
            <Link
              href="/orders"
              className="text-xs font-bold text-brand-black/50 hover:text-brand-black underline underline-offset-2"
            >
              Lihat semua →
            </Link>
          </div>
          <div className="overflow-x-auto">
            {loading ? (
              <div className="p-5 space-y-3">
                {[1, 2, 3].map((i) => <SkeletonBar key={i} />)}
              </div>
            ) : orders.length === 0 ? (
              <div className="py-10 text-center text-sm text-brand-black/40">Belum ada pesanan</div>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b-2 border-brand-black bg-brand-cream">
                    <th className="px-4 py-2.5 text-left text-xs font-black text-brand-black/60 uppercase tracking-wider">
                      No. Order
                    </th>
                    <th className="px-4 py-2.5 text-left text-xs font-black text-brand-black/60 uppercase tracking-wider hidden sm:table-cell">
                      Waktu
                    </th>
                    <th className="px-4 py-2.5 text-left text-xs font-black text-brand-black/60 uppercase tracking-wider">
                      Status
                    </th>
                    <th className="px-4 py-2.5 text-right text-xs font-black text-brand-black/60 uppercase tracking-wider">
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-brand-black/10">
                  {orders.map((order) => {
                    const status = getOrderStatusConfig(order.status, order.kasbon);
                    return (
                      <tr key={order.id} className="hover:bg-brand-yellow/10 transition-colors">
                        <td className="px-4 py-3">
                          <Link
                            href={`/orders/${order.id}`}
                            className="font-bold text-brand-black hover:underline underline-offset-2 font-mono text-xs"
                          >
                            {order.order_number}
                          </Link>
                        </td>
                        <td className="px-4 py-3 text-xs text-brand-black/50 hidden sm:table-cell">
                          {formatDateTime(order.created_at)}
                        </td>
                        <td className="px-4 py-3">
                          <NeoBadge
                            color={status.badge ?? (
                              order.status === "paid"      ? "green"  :
                              order.status === "cancelled" ? "red"    : "yellow"
                            )}
                          >
                            {status.label}
                          </NeoBadge>
                        </td>
                        <td className="px-4 py-3 text-right font-black font-mono text-sm">
                          {formatCurrency(order.total)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </NeoCard>

        {/* Stok Hampir Habis */}
        <NeoCard noPad className="slide-up stagger-2">
          <div className="px-5 py-4 border-b-2 border-brand-black flex items-center justify-between">
            <h3 className="font-black text-sm sm:text-base font-grotesk">Stok Menipis</h3>
            <Link
              href="/products?low_stock=true"
              className="text-xs font-bold text-brand-black/50 hover:text-brand-black underline underline-offset-2"
            >
              Lihat semua →
            </Link>
          </div>
          <div className="divide-y divide-brand-black/10">
            {loading ? (
              <div className="p-5 space-y-3">
                {[1, 2, 3].map((i) => <SkeletonBar key={i} />)}
              </div>
            ) : stock.length === 0 ? (
              <div className="py-10 text-center text-sm text-green-600 font-semibold">
                 Semua stok aman
              </div>
            ) : (
              stock.slice(0, 8).map((p) => (
                <div
                  key={p.id}
                  className="px-5 py-3 flex items-center justify-between hover:bg-brand-yellow/10 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-brand-black truncate">{p.name}</p>
                    <p className="text-xs text-brand-black/40 font-mono">SKU: {p.sku}</p>
                  </div>
                  <div className="text-right shrink-0 ml-3">
                    <p
                      className={`font-black text-sm font-mono ${
                        p.stock === 0 ? "text-red-600" :
                        p.stock <= 5  ? "text-red-500" : "text-orange-500"
                      }`}
                    >
                      {p.stock} sisa
                    </p>
                    <p className="text-xs text-brand-black/40">min. {p.stock_alert}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </NeoCard>
      </div>

      {/* ── Wawasan KasirAI (AI Business Insight) ── */}
      <NeoCard noPad className="slide-up">
        <div className="px-5 py-4 border-b-2 border-brand-black flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-2">
            <Sparkles size={18} className="text-brand-black shrink-0" />
            <div>
              <h3 className="font-black text-sm font-grotesk">Wawasan KasirAI</h3>
              <p className="text-xs text-brand-black/40">
                Wawasan otomatis dari data bisnismu
                {insightsGeneratedAt && `, diperbarui ${insightsGeneratedAt}`}
              </p>
              {insightsStale && !noSales && (
                <NeoBadge color="yellow">Data lama, dibuat {insightsGeneratedAt}</NeoBadge>
              )}
            </div>
          </div>
          {!noSales && (
            <NeoButton size="sm" variant="secondary" onClick={handleGenerateInsights} disabled={generatingInsights}>
              <RefreshCw size={13} className={`${generatingInsights ? "animate-spin" : ""} inline mr-1`} />
              {insights.length > 0 ? "Perbarui" : "Buat wawasan"}
            </NeoButton>
          )}
        </div>
        <div className="p-4">
          {insightsLoading ? (
            <div className="h-[140px] skeleton" />
          ) : noSales ? (
            <div className="text-center py-6 space-y-3">
              <p className="text-sm font-bold text-brand-black/70">Wawasan muncul setelah transaksi pertama.</p>
              <p className="text-xs text-brand-black/50 max-w-md mx-auto">
                KasirAI menganalisis penjualan, stok, dan pelangganmu. Catat satu transaksi dulu, lalu kembali ke sini.
              </p>
              <Link href="/kasir">
                <NeoButton size="sm" variant="primary">Buka Kasir →</NeoButton>
              </Link>
            </div>
          ) : insights.length === 0 ? (
            <div className="text-center py-6 space-y-2">
              <p className="text-sm font-bold text-brand-black/60">Belum ada wawasan AI.</p>
              <p className="text-xs text-brand-black/40 max-w-md mx-auto">
                Klik Buat wawasan, KasirAI akan menganalisis penjualan, stok, dan pelangganmu dari data asli toko.
              </p>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 gap-3">
              {insights.map((ins) => (
                <div
                  key={ins.id}
                  className="border-2 border-brand-black bg-white p-4 shadow-[2px_2px_0_var(--shadow)] transition-transform hover:-translate-y-0.5"
                >
                  <p className="text-xs font-black uppercase tracking-wider text-brand-black/40 mb-1">
                    {ins.type === "sales" ? "Penjualan" : ins.type === "stock" ? "Stok" : "Pelanggan"}
                  </p>
                  <p className="font-black text-sm mb-1">{ins.title}</p>
                  <p className="text-xs text-brand-black/60 leading-relaxed">{ins.body}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </NeoCard>

      {/* ── Forecast Penjualan 7 Hari ── */}
      <NeoCard noPad className="slide-up">
        <div className="px-5 py-4 border-b-2 border-brand-black flex items-center justify-between">
          <div>
            <h3 className="font-black text-sm font-grotesk">Perkiraan 7 Hari ke Depan</h3>
            <p className="text-xs text-brand-black/40">
              Prediksi dari pola penjualanmu
              {forecast?.enough_data && `, keyakinan ${forecast.confidence}, dari ${forecast.based_on_days} hari data`}
            </p>
          </div>
          {forecast?.enough_data && (
            <span className="font-black text-sm font-mono">{formatCurrency(forecast.total)}</span>
          )}
        </div>
        <div className="p-4">
          {forecastLoading ? (
            <div className="h-[140px] skeleton" />
          ) : !forecast?.enough_data ? (
            <p className="py-6 text-center text-sm font-bold text-brand-black/60">
              {forecast
                ? `Belum cukup data: baru ${forecast.based_on_days} dari ${forecast.min_days} hari berisi penjualan.`
                : "Prediksi belum bisa dimuat. Coba muat ulang halaman."}
            </p>
          ) : (
            <div className="flex items-end gap-2 h-[140px]">
              {forecast.days.map((d) => {
                const max = Math.max(...forecast.days.map((x) => x.predicted), 1);
                return (
                  <div key={d.date} className="flex-1 flex flex-col items-center gap-1 min-w-0 h-full justify-end">
                    <span className="text-xs font-mono font-bold text-brand-black/60 truncate w-full text-center">
                      {new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 }).format(d.predicted)}
                    </span>
                    <div
                      className="w-full bg-brand-yellow border-2 border-brand-black transition-all"
                      style={{
                        height: `${Math.max(10, (d.predicted / max) * 100)}%`,
                        boxShadow: "1px 1px 0 var(--shadow)",
                      }}
                      title={`${d.weekday} ${formatCurrency(d.predicted)}`}
                    />
                    <span className="text-xs font-bold text-brand-black/50 capitalize">{d.weekday.slice(0, 3)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </NeoCard>
    </div>
  );
}
