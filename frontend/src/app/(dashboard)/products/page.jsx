"use client";

// ============================================================
// Products Page, CRUD produk + filter & pagination
//
// Data yang diambil:
//   - useProducts hook → GET /api/products (search debounce 500ms,
//     filter status/kategori/stok rendah, pagination via meta)
//   - categoryService.getAll({ is_active: true }) → dropdown kategori
//
// Fitur: tambah/edit produk (modal), hapus, toggle aktif/nonaktif,
// generate SKU otomatis dari nama, upload foto (preview lokal),
// filter stok rendah (dipakai banner "low stock" dari dashboard).
//
// Plan gating: kalau paket Free, backend membatasi jumlah produk
// yang dibaca (meta.is_limited) → banner upgrade ditampilkan.
// ============================================================

import { useState, useEffect } from "react";
import Fab from "@/components/mobile/Fab";
import ProductArt from "@/components/ui/ProductArt";
import ArtPicker from "@/components/ui/ArtPicker";
import { toast } from "@/stores/toastStore";
import Link from "next/link";
import { useProducts }    from "@/hooks/useProducts";
import { useDebounce }    from "@/hooks/useDebounce";
import categoryService    from "@/services/categoryService";
import productService     from "@/services/productService";
import tenantService      from "@/services/tenantService";
import useAuthStore   from "@/stores/authStore";
import NeoButton  from "@/components/ui/NeoButton";
import NeoTable   from "@/components/ui/NeoTable";
import NeoBadge   from "@/components/ui/NeoBadge";
import NeoModal   from "@/components/ui/NeoModal";
import NeoInput   from "@/components/ui/NeoInput";
import StockModal from "@/components/products/StockModal";
import ImportModal from "@/components/products/ImportModal";
import { formatCurrency, getErrorMessage, productErrors } from "@/lib/utils";
import { trackOnce } from "@/lib/analytics";

// Form kosong sebagai nilai awal modal tambah produk
const EMPTY_FORM = {
  name: "", sku: "", description: "",
  price: "", cost: "", stock: "", stock_alert: "5",
  category_id: "", is_active: true, image: null,
  art: undefined, // undefined = tidak diubah, null = otomatis, teks = gambar pustaka
};

/**
 * generateSku, Buat SKU otomatis dari nama produk:
 * 3 huruf pertama tiap kata (uppercase) + angka acak 3 digit.
 * Contoh: "Es Teh Manis" → "EST-MAN-123". Kalau nama kosong → "SKU-123".
 */
function generateSku(name) {
  const suffix = Math.floor(100 + Math.random() * 900);
  const parts = name.trim().split(/\s+/).filter(Boolean).map((w) => w.slice(0, 3).toUpperCase());
  return parts.length ? parts.join("-") + "-" + suffix : "SKU-" + suffix;
}

/**
 * StockBadge, Badge stok bermasalah saja: Habis (≤ 0) atau Menipis (≤ alert).
 */
function StockBadge({ stock, stockAlert }) {
  if (stock <= 0)          return <NeoBadge color="red">Habis</NeoBadge>;
  if (stock <= stockAlert) return <NeoBadge color="orange">Menipis</NeoBadge>;
  return null;
}

export default function ProductsPage() {
  // ── State: pencarian, list produk (via hook), kategori & modal ──
  const [search, setSearch]         = useState("");
  const debouncedSearch             = useDebounce(search, 500);

  const { products, meta, isLoading, updateFilters, goToPage, deleteProduct, refetch: refreshProducts } =
    useProducts({ search: debouncedSearch });

  const [categories,  setCategories] = useState([]);
  const [modal,       setModal]      = useState({ open: false, data: null }); // data = produk yang diedit (null = tambah baru)

  // ── Developer: pilih tenant untuk memfilter produk (lihat 1 tenant saja) ──
  const isDeveloper    = useAuthStore((s) => s.isDeveloper());
  const isAdmin        = useAuthStore((s) => s.user?.role === "admin");
  const [tenants,      setTenants]      = useState([]);
  const [selectedTenant, setSelectedTenant] = useState(""); // "" = semua tenant (default developer)
  const [form,        setForm]       = useState(EMPTY_FORM);
  const [preview,     setPreview]    = useState(null);  // URL preview foto sebelum upload
  const [saving,      setSaving]     = useState(false);
  const [formError,   setFormError]  = useState("");
  const [submitted,   setSubmitted]  = useState(false); // pesan per kolom muncul setelah tekan Simpan
  const errors = submitted ? productErrors(form) : {};
  const [activeFilter, setActiveFilter] = useState("all"); // "all" | "low", filter stok rendah
  const [stockProduct, setStockProduct] = useState(null);  // produk yang dibuka di modal Stok
  const [importOpen, setImportOpen]     = useState(false);

  // ── Data pendukung: ambil daftar tenant (developer) + kategori ──
  useEffect(() => {
    if (isDeveloper) {
      tenantService.getAll()
        .then((res) => setTenants(res.data ?? []))
        .catch(() => {});
    }
  }, [isDeveloper]);

  // Kategori untuk dropdown filter & modal, ikut tenant yang dipilih (developer)
  useEffect(() => {
    const params = { is_active: true };
    if (isDeveloper && selectedTenant) params.tenant_id = selectedTenant;
    categoryService.getAll(params)
      .then((res) => setCategories(res.data ?? res))
      .catch(() => {});
  }, [isDeveloper, selectedTenant]);

  /** handleTenantChange, Ganti tenant yang difilter (developer only). */
  const handleTenantChange = (e) => {
    const val = e.target.value;
    setSelectedTenant(val);
    updateFilters({ tenant_id: val || undefined, page: 1 });
  };

  /**
   * openModal, Buka modal tambah (data=null) atau edit (data=produk).
   * Form di-pre-fill dari data produk; field yang tidak ada diberi default.
   */
  const openModal = (data = null) => {
    setForm(data
      ? {
          name: data.name, sku: data.sku, description: data.description ?? "",
          price: data.price, cost: data.cost ?? "", stock: data.stock, stock_alert: data.stock_alert ?? "5",
          category_id: data.category_id ?? data.category?.id ?? "",
          is_active: data.is_active, image: null, art: undefined,
        }
      : EMPTY_FORM
    );
    setPreview(data?.image_url ?? null);
    setModal({ open: true, data });
    setFormError("");
    setSubmitted(false);
  };

  // Aksi cepat "Tambah Produk" di Dashboard: /products?new=1 → buka modal tambah,
  // lalu bersihkan URL supaya refresh tidak membukanya lagi.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("new") !== "1") return;
    openModal();
    window.history.replaceState(null, "", window.location.pathname);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Banner stok menipis di Dashboard: /products?low_stock=true → filter langsung aktif.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("low_stock") === "true") handleStockFilter("low");
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** closeModal, Tutup modal & buang preview foto. */
  const closeModal = () => {
    setModal({ open: false, data: null });
    setPreview(null);
  };

  /**
   * handleImageChange, Simpan File gambar ke form + buat URL preview
   * lokal via URL.createObjectURL (hanya preview, upload terjadi saat save).
   */
  const handleImageChange = (file) => {
    setForm((p) => ({ ...p, image: file, art: undefined }));
    setPreview(URL.createObjectURL(file));
  };

  /** handleArtChange, Pakai gambar pustaka (atau null = otomatis); foto dilepas. */
  const handleArtChange = (art) => {
    setForm((p) => ({ ...p, image: null, art }));
    setPreview(null);
  };

  /** handleFieldChange, Curried handler untuk input generik per nama field. */
  const handleFieldChange = (field) => (e) =>
    setForm((p) => ({ ...p, [field]: e.target.value }));

  /** handleAutoSku, Isi field SKU otomatis dari nama produk saat ini. */
  const handleAutoSku = () => {
    if (!form.name.trim()) return;
    setForm((p) => ({ ...p, sku: generateSku(p.name) }));
  };

  /**
   * handleSave, Simpan produk (create atau update sesuai modal.data).
   * Field numerik dikonversi ke Number; cost boleh kosong (null);
   * kalau tidak ada file gambar, key image dihapus dari payload.
   */
  const handleSave = async (e) => {
    e.preventDefault();
    setSubmitted(true);
    setFormError("");
    if (Object.keys(productErrors(form)).length) return;
    setSaving(true);
    try {
      const payload = {
        ...form,
        price: Number(form.price),
        cost: form.cost === "" ? null : Number(form.cost),
        stock: Number(form.stock),
        stock_alert: form.stock_alert === "" ? undefined : Number(form.stock_alert),
      };
      if (!form.image) delete payload.image;
      // Stok yang tidak diubah tidak dikirim, supaya penjualan selagi form terbuka tidak tertimpa
      if (modal.data && payload.stock === Number(modal.data.stock)) delete payload.stock;

      if (modal.data) await productService.update(modal.data.id, payload);
      else {
        await productService.create(payload);
        trackOnce("product_created_first");
      }

      closeModal();
      refreshProducts();
    } catch (err) {
      setFormError(getErrorMessage(err));
    } finally { setSaving(false); }
  };

  /** handleDelete, Hapus produk dengan konfirmasi dialog. */
  const handleDelete = async (id, name) => {
    if (!confirm(`Hapus produk "${name}"?`)) return;
    try { await deleteProduct(id); }
    catch (err) { toast(getErrorMessage(err), "error"); }
  };

  /**
   * handleToggleStatus, Aktif/nonaktifkan produk. Backend butuh payload
   * lengkap pada PUT, jadi field penting dikirim ulang dari data row.
   */
  const handleToggleStatus = async (row) => {
    try {
      await productService.update(row.id, {
        name: row.name,
        sku: row.sku,
        price: row.price,
        stock_alert: row.stock_alert,
        category_id: row.category_id ?? row.category?.id ?? "",
        is_active: !row.is_active,
      });
      refreshProducts();
    } catch (err) {
      toast(getErrorMessage(err), "error");
    }
  };

  /**
   * handleStockFilter, Toggle filter "stok rendah". Meneruskan query param
   * low_stock ke useProducts (undefined = filter dihapus).
   */
  const handleStockFilter = (type) => {
    setActiveFilter(type);
    if (type === "low") {
      updateFilters({ low_stock: "true", page: 1 });
    } else {
      updateFilters({ low_stock: undefined, page: 1 });
      window.history.replaceState(null, "", window.location.pathname);
    }
  };

  /**
   * handleSortChange, Sortir tabel (developer only untuk opsi "Tenant").
   * Value select berbentuk "sort_by:sort_order".
   */
  const handleSortChange = (e) => {
    const [sort_by, sort_order] = e.target.value.split(":");
    updateFilters({ sort_by, sort_order, page: 1 });
  };

  // ── Definisi kolom tabel (dipakai NeoTable) ──
  const columns = [
    {
      key: "name", label: "Produk",
      render: (val, row) => (
        <div className="flex items-center gap-3">
          <ProductArt src={row.image_url} art={row.art} name={val} category={row.category} className="w-11 h-11" />
          <div>
            <p className="font-bold text-sm">{val}</p>
            <p className="text-xs text-brand-black/40 font-mono">{row.sku}</p>
          </div>
        </div>
      ),
    },
    { key: "category",  label: "Kategori", render: (v) => v?.name ?? <span className="text-brand-black/30">-</span> },
    ...(isDeveloper ? [{
      key: "tenant", label: "Tenant",
      render: (v) => v?.name ?? <span className="text-brand-black/30">-</span>,
    }] : []),
    { key: "price",     label: "Harga",    render: (v) => <span className="font-mono font-bold">{formatCurrency(v)}</span> },
    {
      key: "cost",
      label: "Modal",
      render: (v, row) => (
        <div>
          <p className="font-mono font-bold">{v ? formatCurrency(v) : <span className="text-brand-muted">-</span>}</p>
          {v > 0 && row.price > 0 && (
            <p className={`text-[10px] font-black font-mono ${Number(row.price) < Number(v) ? "text-danger" : "text-success"}`}>
              {(((row.price - v) / row.price) * 100).toLocaleString("id-ID", { maximumFractionDigits: 1 })}% margin
            </p>
          )}
        </div>
      ),
    },
    {
      key: "stock", label: "Stok",
      render: (v, row) => (
        <div className="flex items-center gap-2">
          <span className="font-mono font-black">{v}</span>
          <StockBadge stock={Number(v)} stockAlert={Number(row.stock_alert ?? 5)} />
        </div>
      ),
    },
    {
      key: "is_active", label: "Status",
      render: (v, row) => (
        <div className="flex items-center gap-2">
          <button
            type="button"
            role="switch"
            aria-checked={!!v}
            aria-label={`Produk aktif: ${row.name}`}
            onClick={() => handleToggleStatus(row)}
            className={`relative w-10 h-6 rounded-full border-2 border-brand-black transition-colors shrink-0 ${v ? "bg-success" : "bg-brand-sand"}`}
            style={{ boxShadow: "1px 1px 0 var(--shadow)" }}
            title={v ? "Nonaktifkan" : "Aktifkan"}
          >
            <span
              className={`absolute top-[2px] w-[18px] h-[18px] rounded-full bg-white transition-all ${v ? "left-[19px]" : "left-[2px]"}`}
            />
          </button>
          {!v && <NeoBadge color="gray">Nonaktif</NeoBadge>}
        </div>
      ),
    },
    {
      key: "id", label: "Aksi",
      render: (id, row) => (
        <div className="flex flex-wrap gap-2">
          <NeoButton size="sm" variant="secondary" onClick={() => openModal(row)}>Edit</NeoButton>
          <NeoButton size="sm" variant="secondary" onClick={() => setStockProduct(row)}>Stok</NeoButton>
          <NeoButton size="sm" variant="danger" onClick={() => handleDelete(id, row.name)}>Hapus</NeoButton>
        </div>
      ),
    },
  ];

  // Label paket untuk teks banner limit plan (harus sinkron dengan backend)
  const PLAN_LABEL = { free: "Free", pro: "Pro", enterprise: "Enterprise" };

  // ── Render: header → banner limit plan → filter → tabel → pagination → modal ──
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-2xl font-black font-grotesk">Produk</h2>
          <p className="text-sm text-brand-black/50">
            {meta?.is_limited
              ? `${meta.total} dari ${meta.total_in_tenant} produk ditampilkan · ${PLAN_LABEL[meta.plan] ?? meta.plan}`
              : `${meta?.total ?? 0} produk`
            }
          </p>
        </div>
        <div className="flex gap-2">
          {/* Impor hanya untuk akun yang punya toko */}
          {!isDeveloper && <NeoButton variant="secondary" onClick={() => setImportOpen(true)}>Impor</NeoButton>}
          <NeoButton className="max-lg:hidden" onClick={() => openModal()}>+ Tambah Produk</NeoButton>
        </div>
        <Fab label="Tambah" onClick={() => openModal()} />
      </div>

      {/* Plan limit banner */}
      {meta?.is_limited && (
        <div className="flex items-center justify-between gap-4 px-4 py-3 bg-amber-50 border-2 border-amber-400 rounded-md">
          <div className="flex items-center gap-3">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5 text-amber-500 shrink-0">
              <path d="M12 2L2 19h20L12 2z"/><line x1="12" y1="9" x2="12" y2="13"/><circle cx="12" cy="17" r="0.5" fill="currentColor"/>
            </svg>
            <div>
              <p className="font-black text-amber-800 text-sm">
                Paket {PLAN_LABEL[meta.plan] ?? meta.plan}, hanya {meta.plan_limit} produk yang ditampilkan
              </p>
              <p className="text-xs text-amber-700">
                Toko ini punya {meta.total_in_tenant} produk. Upgrade untuk lihat & kelola semua.
              </p>
            </div>
          </div>
          {isAdmin && (
            <Link href="/upgrade">
              <NeoButton size="sm" variant="primary">Upgrade →</NeoButton>
            </Link>
          )}
        </div>
      )}

      <div className="filter-bar flex gap-2 sm:gap-3 flex-wrap">
        {isDeveloper && (
          <select onChange={handleTenantChange} value={selectedTenant}
            className="px-3 py-2 text-sm border-2 border-brand-black outline-none bg-white font-bold"
            style={{ boxShadow: "2px 2px 0 var(--shadow)" }}>
            <option value="">Semua Tenant</option>
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}{t.is_active === false ? " (nonaktif)" : ""}
              </option>
            ))}
          </select>
        )}
        <input value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari produk atau SKU..."
          className="flex-1 min-w-full sm:min-w-[200px] order-first px-3 py-2 text-sm border-2 border-brand-black outline-none focus:border-brand-yellow"
          style={{ boxShadow: "2px 2px 0 var(--shadow)" }} />
        <select onChange={(e) => updateFilters({ is_active: e.target.value, page: 1 })}
          className="px-3 py-2 text-sm border-2 border-brand-black outline-none bg-white"
          style={{ boxShadow: "2px 2px 0 var(--shadow)" }}>
          <option value="">Semua Status</option>
          <option value="true">Aktif</option>
          <option value="false">Nonaktif</option>
        </select>
        <select onChange={(e) => updateFilters({ category_id: e.target.value, page: 1 })}
          className="px-3 py-2 text-sm border-2 border-brand-black outline-none bg-white"
          style={{ boxShadow: "2px 2px 0 var(--shadow)" }}>
          <option value="">Semua Kategori</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        {isDeveloper && (
          <select onChange={handleSortChange} defaultValue="created_at:desc"
            className="px-3 py-2 text-sm border-2 border-brand-black outline-none bg-white font-bold"
            style={{ boxShadow: "2px 2px 0 var(--shadow)" }}>
            <option value="created_at:desc">Terbaru</option>
            <option value="name:asc">Nama A-Z</option>
            <option value="price:asc">Harga Terendah</option>
            <option value="stock:asc">Stok Terendah</option>
            <option value="tenant:asc">Tenant A-Z</option>
          </select>
        )}
      </div>

      <div className="flex gap-2">
        <button
          onClick={() => handleStockFilter("all")}
          className={`px-3 py-1.5 text-sm font-bold border-2 border-brand-black transition-colors ${activeFilter === "all" ? "bg-brand-yellow" : "bg-white hover:bg-brand-yellow/30"}`}
          style={{ boxShadow: "2px 2px 0 var(--shadow)" }}
        >
          Semua
        </button>
        <button
          onClick={() => handleStockFilter("low")}
          className={`px-3 py-1.5 text-sm font-bold border-2 border-brand-black transition-colors ${activeFilter === "low" ? "bg-warning" : "bg-white hover:bg-warning/20"}`}
          style={{ boxShadow: "2px 2px 0 var(--shadow)" }}
        >
          Stok Rendah
        </button>
      </div>

      <NeoTable columns={columns} data={products} isLoading={isLoading} emptyText="Belum ada produk" />

      {meta && meta.last_page > 1 && (
        <div className="flex justify-center gap-2 flex-wrap">
          {Array.from({ length: Math.min(meta.last_page, 10) }, (_, i) => i + 1).map((p) => (
            <button key={p} onClick={() => goToPage(p)}
              className={`w-11 h-11 text-sm font-bold border-2 border-brand-black ${p === meta.current_page ? "bg-brand-yellow" : "bg-white hover:bg-brand-yellow/30"}`}
              style={{ boxShadow: "2px 2px 0 var(--shadow)" }}>{p}</button>
          ))}
        </div>
      )}

      <ImportModal isOpen={importOpen} onClose={() => setImportOpen(false)}
        onImported={() => {
          refreshProducts();
          categoryService.getAll({ is_active: true }).then((res) => setCategories(res.data ?? res)).catch(() => {});
        }} />

      <StockModal product={stockProduct} onClose={() => setStockProduct(null)} onChanged={refreshProducts} />

      <NeoModal
        isOpen={modal.open}
        onClose={closeModal}
        size="lg"
        title={modal.data ? "Edit Produk" : "Tambah Produk"}
        footer={
          <div className="flex gap-3 justify-end">
            <NeoButton variant="ghost" onClick={closeModal} disabled={saving}>Batal</NeoButton>
            <NeoButton variant="primary" onClick={handleSave} disabled={saving}>
              {saving ? "Menyimpan..." : "Simpan Produk"}
            </NeoButton>
          </div>
        }
      >
        <form onSubmit={handleSave} noValidate className="space-y-4">
          {formError && (
            <p className="text-sm text-red-600 font-semibold bg-red-50 p-3 border-2 border-red-300">{formError}</p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <NeoInput label="Nama Produk" id="prod-name" required error={errors.name}
              value={form.name} onChange={handleFieldChange("name")}
              placeholder="Contoh: Es Teh Manis" />
            <div className="flex flex-col gap-1">
              <label htmlFor="prod-sku" className="text-sm font-bold text-brand-black">SKU <span className="text-red-500">*</span></label>
              <div className="flex gap-2">
                <input
                  id="prod-sku"
                  required
                  value={form.sku}
                  onChange={handleFieldChange("sku")}
                  placeholder="Contoh: ETM-001"
                  className="flex-1 min-w-0 px-3 py-2 text-sm border-2 border-brand-black outline-none focus:border-brand-yellow"
                  style={{ boxShadow: "2px 2px 0 var(--shadow)" }}
                />
                <button
                  type="button"
                  onClick={handleAutoSku}
                  className="px-3 py-2 text-xs font-bold border-2 border-brand-black bg-brand-yellow hover:bg-brand-yellow/70 shrink-0"
                  style={{ boxShadow: "2px 2px 0 var(--shadow)" }}
                  title="Generate SKU dari nama produk"
                >
                  Auto
                </button>
              </div>
              {errors.sku && <p className="text-xs font-semibold text-red-500">{errors.sku}</p>}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <NeoInput label="Harga Jual (Rp)" id="prod-price" type="number" required min="0" error={errors.price}
              value={form.price} onChange={handleFieldChange("price")}
              placeholder="5000" />
            <NeoInput label="Harga Modal (Rp)" id="prod-cost" type="number" min="0" error={errors.cost}
              value={form.cost} onChange={handleFieldChange("cost")}
              placeholder="4500" />
            <NeoInput label="Stok" id="prod-stock" type="number" required min="0" error={errors.stock}
              value={form.stock} onChange={handleFieldChange("stock")}
              placeholder="100" />
            <NeoInput label="Min. Stok" id="prod-alert" type="number" min="0" error={errors.stock_alert}
              value={form.stock_alert} onChange={handleFieldChange("stock_alert")}
              placeholder="5" />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="prod-category" className="text-sm font-bold text-brand-black">Kategori <span className="text-red-500">*</span></label>
            <select
              id="prod-category"
              required
              value={form.category_id}
              onChange={handleFieldChange("category_id")}
              className="w-full px-3 py-2 text-sm border-2 border-brand-black outline-none bg-white focus:border-brand-yellow"
              style={{ boxShadow: "2px 2px 0 var(--shadow)" }}
            >
              <option value="">-- Pilih Kategori --</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            {errors.category_id && <p className="text-xs font-semibold text-red-500">{errors.category_id}</p>}
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-sm font-bold text-brand-black">Deskripsi</label>
            <textarea
              value={form.description}
              onChange={handleFieldChange("description")}
              placeholder="Deskripsi produk (opsional)..."
              rows={3}
              className="w-full px-3 py-2 text-sm border-2 border-brand-black outline-none focus:border-brand-yellow resize-none"
              style={{ boxShadow: "2px 2px 0 var(--shadow)" }}
            />
          </div>

          <ArtPicker
            name={form.name}
            category={categories.find((c) => String(c.id) === String(form.category_id)) ?? modal.data?.category}
            art={form.art === undefined ? modal.data?.art : form.art}
            photo={preview}
            onArt={handleArtChange}
            onFile={handleImageChange}
          />

          <label className="flex items-center gap-3 cursor-pointer">
            <input type="checkbox" checked={form.is_active}
              onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))}
              className="w-4 h-4 border-2 border-brand-black" />
            <span className="text-sm font-bold">Produk aktif (tampil di kasir &amp; katalog)</span>
          </label>
        </form>
      </NeoModal>
    </div>
  );
}
