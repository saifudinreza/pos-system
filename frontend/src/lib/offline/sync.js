// ============================================================
// offline/sync.js, sinkronisasi kasir offline <-> server
//
// Tiga pekerjaan:
//  1. pullCatalog()  : unduh produk/kategori/shift/QRIS ke IndexedDB
//                      (GET /api/sync/catalog, delta via ?since=)
//  2. enqueueOrder() : simpan order tunai/QRIS toko ke outbox (selalu, online
//                      maupun offline: satu jalur checkout, tidak ada dua kode)
//  3. pushOutbox()   : kirim outbox ke POST /api/sync/orders, idempoten lewat
//                      client_uuid, jadi aman dikirim ulang kapan pun
//
// startSyncEngine() menjalankan semuanya otomatis: saat halaman kasir dibuka,
// saat koneksi kembali, saat tab aktif lagi, dan berkala.
// Midtrans TIDAK lewat sini (butuh internet, alur lama di halaman kasir).
// ============================================================

import api from "@/lib/axios";
import authService from "@/services/authService";
import useOfflineStore from "@/stores/offlineStore";
import useAuthStore from "@/stores/authStore";
import { setStoredUser, sessionState } from "@/lib/session";
import { db, getMeta, setMeta, clearCatalog } from "@/lib/offline/db";

const BATCH_SIZE        = 50;              // sama dengan batas backend
const PUSH_INTERVAL_MS  = 30 * 1000;       // coba kirim / cek koneksi tiap 30 detik
const PULL_INTERVAL_MS  = 5 * 60 * 1000;   // segarkan katalog tiap 5 menit
const REQUEST_TIMEOUT   = 20 * 1000;       // Render bisa cold start, jangan terlalu pendek

const setStatus = (patch) => useOfflineStore.getState().setStatus(patch);

/** Error tanpa response = jaringan putus / server tidak terjangkau (termasuk 502/504 proxy, lihat lib/axios.js). */
export const isNetworkError = (err) => !!err && !err.response;

function currentUser() {
  return authService.getStoredUser();
}

// ── Status outbox ──────────────────────────────────────────

/** Hitung ulang jumlah pending/rejected untuk toko yang sedang login. */
export async function refreshCounts() {
  const tenantId = currentUser()?.tenant_id;
  if (!tenantId) return;
  // Order tanpa toko (belum bisa diselamatkan) ikut dihitung "perlu dicek"
  const all = await db.outbox.filter((o) => o.tenant_id === tenantId || (!o.tenant_id && o.status === "pending")).toArray();
  const pending = all.filter((o) => o.tenant_id && o.status === "pending");
  setStatus({
    pendingCount:    pending.length,
    rejectedCount:   all.filter((o) => o.status === "rejected" || !o.tenant_id).length,
    oldestPendingAt: pending.reduce((min, o) => (!min || o.created_at < min ? o.created_at : min), null),
  });
}

/**
 * Order yang tersimpan tanpa toko (dibuat tab versi lama setelah sesinya
 * ditukar) diberi toko yang aktif, HANYA kalau semua produknya ada di katalog
 * toko itu. Selain itu dibiarkan dan tetap tampil di daftar antrian.
 */
export async function rescueOrphans() {
  const user = currentUser();
  if (!user?.tenant_id || sessionState() !== "ok") return;
  if ((await getMeta("tenant_id")) !== user.tenant_id) return;

  const orphans = await db.outbox.filter((o) => !o.tenant_id && o.status === "pending").toArray();
  for (const o of orphans) {
    const products = await db.products.bulkGet(o.payload.items.map((i) => i.product_id));
    if (products.every(Boolean)) {
      await db.outbox.update(o.client_uuid, { tenant_id: user.tenant_id, user_id: user.id });
    }
  }
}

/**
 * Kurangi stok lokal sebanyak order yang belum terkirim, supaya grid kasir
 * akurat setelah stok ditimpa angka dari server (yang belum memuat order itu).
 * @param {Set<number>|null} onlyIds batasi ke produk ini (delta), null = semua
 */
async function applyPendingToStock(tenantId, onlyIds = null) {
  const pending = await db.outbox.where("tenant_id").equals(tenantId)
    .filter((o) => o.status === "pending").toArray();
  const qty = {};
  for (const o of pending) {
    for (const it of o.payload.items) {
      if (onlyIds && !onlyIds.has(it.product_id)) continue;
      qty[it.product_id] = (qty[it.product_id] ?? 0) + it.quantity;
    }
  }
  for (const [id, q] of Object.entries(qty)) {
    await db.products.where("id").equals(Number(id)).modify((p) => { p.stock -= q; });
  }
}

// ── 1. Katalog ─────────────────────────────────────────────

let pulling = null;

/**
 * pullCatalog, unduh katalog. Delta kalau sudah pernah unduh untuk toko yang
 * sama, penuh kalau belum / ganti toko. Mengembalikan true kalau berhasil.
 */
export function pullCatalog() {
  if (!pulling) pulling = doPull().finally(() => { pulling = null; });
  return pulling;
}

async function doPull() {
  const user = currentUser();
  if (!user?.tenant_id) return false;

  const storedTenant = await getMeta("tenant_id");
  if (storedTenant && storedTenant !== user.tenant_id) await clearCatalog();
  const since = storedTenant === user.tenant_id ? await getMeta("server_time") : null;

  let data;
  try {
    setStatus({ syncing: true });
    const res = await api.get("/sync/catalog", {
      params: since ? { since } : {},
      timeout: REQUEST_TIMEOUT,
    });
    data = res.data?.data;
  } catch (err) {
    if (isNetworkError(err)) setStatus({ online: false });
    return false;
  } finally {
    setStatus({ syncing: false });
  }
  if (!data) return false;

  const toRow = (p) => ({ ...p, category_id: p.category?.id ?? null });

  await db.transaction("rw", db.products, db.categories, db.meta, db.outbox, async () => {
    if (data.full) {
      await db.products.clear();
      await db.categories.clear();
    }
    await db.products.bulkPut(data.products.map(toRow));
    await db.categories.bulkPut(data.categories);

    // Buang yang sudah tidak berlaku (dinonaktifkan, dihapus, lewat limit paket)
    const keepP = new Set(data.product_ids);
    const keepC = new Set(data.category_ids);
    await db.products.filter((p) => !keepP.has(p.id)).delete();
    await db.categories.filter((c) => !keepC.has(c.id)).delete();

    // Stok dari server belum memuat order yang masih di outbox
    await applyPendingToStock(
      user.tenant_id,
      data.full ? null : new Set(data.products.map((p) => p.id))
    );

    await setMeta({
      tenant_id:        user.tenant_id,
      server_time:      data.server_time,
      shift:            data.shift,
      tenant:           data.tenant,
      plan:             data.plan,
      tax_rate:         data.tax_rate,
      // Server yang belum mengenal diskon: kolom diskon disembunyikan
      discount_supported: data.discount_supported === true,
      kasbon_supported:   data.kasbon_supported === true,
      max_offline_days: data.max_offline_days,
      last_online_at:   new Date().toISOString(),
    });
  });

  // Admin mengubah setelan PPN saat kasir terbuka → ikut tarif baru tanpa reload
  const current = useAuthStore.getState().user;
  if (current && data.tax_rate !== undefined && current.tax_rate !== data.tax_rate) {
    const updated = { ...current, tax_rate: data.tax_rate, tax_enabled: data.tax_rate > 0 };
    useAuthStore.getState().setUser(updated);
    setStoredUser(updated); // tetap berlaku saat aplikasi dibuka lagi tanpa internet
  }

  await rescueOrphans();
  await refreshCounts();
  setStatus({ online: true, lastSyncAt: new Date().toISOString(), catalogReady: true });
  return true;
}

// ── 2. Outbox ──────────────────────────────────────────────

/** UUID v4. crypto.randomUUID hanya ada di konteks aman (https/localhost). */
export function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * enqueueOrder, simpan order tunai/QRIS toko ke outbox + kurangi stok lokal.
 *
 * @param {{ items: {product_id:number, quantity:number, price:number}[],
 *           payment_method: "cash"|"qris", amount_tendered?: number,
 *           customer_phone?: string, notes?: string, shift_id?: number,
 *           total?: number, tax_rate?: number, discount?: number }} order
 * @returns {Promise<object>} entri outbox (punya client_uuid & local_number)
 */
export async function enqueueOrder(order) {
  // Order tidak boleh tersimpan tanpa toko atau atas nama akun lain
  if (sessionState() !== "ok") {
    const error = new Error("Sesi berakhir atau akun lain sudah masuk. Silakan masuk lagi, keranjang tidak hilang.");
    error.code = "ERR_SESSION";
    throw error;
  }
  const user = currentUser();
  if (!user?.tenant_id) throw new Error("Akun ini belum terhubung ke toko. Silakan masuk lagi.");
  const id   = uuid();
  const entry = {
    client_uuid:  id,
    tenant_id:    user.tenant_id,
    user_id:      user.id ?? null,
    local_number: "OFF-" + id.replace(/-/g, "").slice(0, 6).toUpperCase(),
    total:        order.total ?? null,   // untuk daftar di indikator & struk
    status:       "pending",
    created_at:   new Date().toISOString(),
    order_number: null,
    created_offline: !useOfflineStore.getState().online,
    flags:        [],
    reason:       null,
    payload: {
      client_uuid:       id,
      device_created_at: new Date().toISOString(),
      payment_method:    order.payment_method,
      amount_tendered:   order.amount_tendered ?? null,
      customer_phone:    order.customer_phone || null,
      notes:             order.notes || null,
      shift_id:          order.shift_id ?? null,
      // Tarif PPN yang benar-benar dibayar pelanggan (0 atau 0.11)
      tax_rate:          order.tax_rate,
      discount:          order.discount ?? 0,
      // Total yang ditagih ke pelanggan, untuk dibandingkan dengan hitungan server
      total_seen:        order.total ?? null,
      items: order.items.map((i) => ({
        product_id: i.product_id,
        quantity:   i.quantity,
        price_seen: i.price,
      })),
    },
  };

  await db.transaction("rw", db.outbox, db.products, async () => {
    await db.outbox.add(entry);
    for (const it of entry.payload.items) {
      await db.products.where("id").equals(it.product_id).modify((p) => { p.stock -= it.quantity; });
    }
  });
  await refreshCounts();
  return entry;
}

let pushing = null;

/** pushOutbox, kirim semua order pending toko ini. Aman dipanggil berkali-kali. */
export function pushOutbox() {
  if (!pushing) pushing = doPush().finally(() => { pushing = null; });
  return pushing;
}

const OFFLINE_AFTER_MS = 60 * 1000;

/**
 * Order dianggap "offline" (badge di halaman Pesanan) kalau dibuat saat
 * perangkat offline, atau baru terkirim lebih dari 1 menit setelah dibuat.
 */
const createdOffline = (e) =>
  !!e.created_offline || Date.now() - new Date(e.created_at).getTime() > OFFLINE_AFTER_MS;

async function sendBatch(entries) {
  const res = await api.post(
    "/sync/orders",
    // created_by: kasir pembuat, bisa beda dengan akun yang sedang mengirim
    { orders: entries.map((e) => ({ ...e.payload, created_by: e.user_id ?? null, created_offline: createdOffline(e) })) },
    { timeout: REQUEST_TIMEOUT }
  );
  return res.data?.data?.results ?? [];
}

async function applyResults(results) {
  for (const r of results) {
    const patch = r.status === "rejected"
      ? { status: "rejected", reason: r.reason ?? "Ditolak server." }
      : {
          status: "done", order_number: r.order_number ?? null, order_id: r.order_id ?? null, flags: r.flags ?? [],
          // Angka yang dicatat server (server lama tidak mengirimnya)
          server: r.total === undefined ? null : { subtotal: r.subtotal, discount: r.discount, tax: r.tax, total: r.total },
        };
    await db.outbox.update(r.client_uuid, { ...patch, synced_at: new Date().toISOString() });
  }
}

async function doPush() {
  const tenantId = currentUser()?.tenant_id;
  if (!tenantId) return;

  try {
    await rescueOrphans();
    for (;;) {
      // Urut waktu (yang paling lama dulu), hanya milik toko yang sedang login
      const batch = await db.outbox.orderBy("created_at")
        .filter((o) => o.tenant_id === tenantId && o.status === "pending")
        .limit(BATCH_SIZE).toArray();
      if (!batch.length) break;

      setStatus({ syncing: true });
      try {
        await applyResults(await sendBatch(batch));
        setStatus({ online: true });
        // Jaga-jaga: kalau ada entri yang tidak dibalas server, jangan berputar terus
        const left = await db.outbox.bulkGet(batch.map((e) => e.client_uuid));
        if (left.some((e) => e?.status === "pending")) break;
      } catch (err) {
        if (isNetworkError(err)) { setStatus({ online: false }); break; }
        if (err.response?.status !== 422) break; // 5xx / 401: coba lagi nanti

        // 422 = payload ditolak validasi. Kirim satu per satu supaya satu order
        // rusak tidak menahan yang lain; yang tetap 422 ditandai rejected.
        for (const entry of batch) {
          try {
            await applyResults(await sendBatch([entry]));
          } catch (e) {
            if (e.response?.status === 422) {
              await db.outbox.update(entry.client_uuid, {
                status: "rejected",
                reason: e.response?.data?.message ?? "Data order tidak valid.",
              });
            } else {
              throw e;
            }
          }
        }
      }
    }
  } catch (err) {
    if (isNetworkError(err)) setStatus({ online: false });
  } finally {
    setStatus({ syncing: false });
    await refreshCounts();
  }
}

/** Ambil entri outbox (mis. untuk memperbarui nomor di struk setelah terkirim). */
export function getOutboxEntry(clientUuid) {
  return db.outbox.get(clientUuid);
}

// ── Shift ─────────────────────────────────────────────────

/**
 * Apakah sekarang masih dalam jam shift? Sama dengan ShiftController::current()
 * (termasuk shift lewat tengah malam), dipakai saat offline.
 */
export function isWithinShiftWindow(shift, now = new Date()) {
  if (!shift?.start_time || !shift?.end_time) return true;
  const pad = (n) => String(n).padStart(2, "0");
  const t = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const { start_time: start, end_time: end } = shift;
  return end < start ? (t >= start || t <= end) : (t >= start && t <= end);
}

// ── Mesin sinkronisasi ────────────────────────────────────

/**
 * startSyncEngine, jalankan sinkronisasi otomatis. Panggil sekali dari layout
 * kasir; kembalikan fungsi untuk menghentikannya (cleanup useEffect).
 */
export function startSyncEngine() {
  let stopped = false;
  let lastPull = 0;

  const cycle = async ({ forcePull = false } = {}) => {
    if (stopped) return;
    await pushOutbox();
    if (forcePull || Date.now() - lastPull > PULL_INTERVAL_MS || !useOfflineStore.getState().online) {
      if (await pullCatalog()) lastPull = Date.now();
      // Pull sukses = koneksi pulih: kirim yang tertunda
      if (useOfflineStore.getState().pendingCount > 0) await pushOutbox();
    }
  };

  // Katalog lokal sudah ada dari sesi sebelumnya? Grid bisa langsung tampil.
  db.products.count().then((n) => n > 0 && setStatus({ catalogReady: true })).catch(() => {});
  refreshCounts();
  cycle({ forcePull: true });

  const onOnline  = () => cycle({ forcePull: true });
  const onOffline = () => setStatus({ online: false });
  const onVisible = () => document.visibilityState === "visible" && cycle();

  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  document.addEventListener("visibilitychange", onVisible);

  const timer = setInterval(() => {
    const s = useOfflineStore.getState();
    if (!s.online || s.pendingCount > 0 || Date.now() - lastPull > PULL_INTERVAL_MS) cycle();
  }, PUSH_INTERVAL_MS);

  return () => {
    stopped = true;
    clearInterval(timer);
    window.removeEventListener("online", onOnline);
    window.removeEventListener("offline", onOffline);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

/** syncNow, tombol "Sinkron sekarang" di indikator. */
export const syncNow = async () => {
  await pushOutbox();
  await pullCatalog();
  await pushOutbox();
};
