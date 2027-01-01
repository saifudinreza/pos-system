// ============================================================
// sw.js, Service Worker KasirAI (kasir offline)
//
// Tujuan: halaman /kasir tetap bisa DIBUKA tanpa internet. Datanya sendiri
// (produk, antrian transaksi) ada di IndexedDB, diurus lib/offline/sync.js.
//
// Strategi cache:
//  - Navigasi /kasir      : network-first, simpan salinan HTML terakhir yang
//                           sukses. Offline → pakai salinan itu.
//  - Navigasi lain        : network-first, offline → /offline.html.
//  - /_next/static/*      : cache-first (nama file sudah ber-hash, tidak berubah)
//  - Gambar produk & QRIS : stale-while-revalidate (/api/media/* di backend,
//                           /_next/image), dibatasi 300 entri
//  - Ilustrasi pustaka    : cache-first (/images/pustaka/*, produk tanpa foto)
//  - Font Google          : cache-first
//  - API JSON             : TIDAK di-cache di sini (biar IndexedDB yang pegang)
//
// Ganti VERSION kalau strategi di file ini berubah; cache lama dihapus saat activate.
// Dikecualikan dari middleware.js (matcher) supaya tidak di-redirect ke /login.
// ============================================================

const VERSION      = "v3";
const PAGE_CACHE   = `kasirai-pages-${VERSION}`;
const STATIC_CACHE = `kasirai-static-${VERSION}`;
const MEDIA_CACHE  = "kasirai-media-v2"; // gambar produk tidak perlu diunduh ulang
const KEEP = [PAGE_CACHE, STATIC_CACHE, MEDIA_CACHE];
const MEDIA_LIMIT  = 300;
const OFFLINE_URL  = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(PAGE_CACHE)
      .then((cache) => cache.addAll([OFFLINE_URL, "/manifest.webmanifest"]))
      // Versi baru terpasang saat aplikasi dibuka online: simpan /kasir terbaru
      .then(() => cacheKasir().catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then(async (keys) => {
        const old = keys.filter((k) => k.startsWith("kasirai-") && !KEEP.includes(k));
        await carryOver(old);
        await Promise.all(old.map((k) => caches.delete(k)));
      })
      .then(() => self.clients.claim())
  );
});

/** Simpan halaman /kasir beserta file JS/CSS-nya, supaya bisa dibuka offline. */
async function cacheKasir() {
  const response = await fetch("/kasir", { credentials: "same-origin", cache: "no-store" });
  if (!response.ok || response.redirected) return; // belum login
  const html = await response.clone().text();
  const assets = new Set(html.match(/\/_next\/static\/[^"'\\\s]+\.(?:js|css)/g));
  const statics = await caches.open(STATIC_CACHE);
  await Promise.allSettled([...assets].map((asset) => statics.add(asset)));
  await (await caches.open(PAGE_CACHE)).put("/kasir", response);
}

// Pindahkan isi cache versi lama: file statis selalu (namanya ber-hash), halaman
// /kasir hanya kalau yang baru belum berhasil diambil.
async function carryOver(oldNames) {
  const pages = await caches.open(PAGE_CACHE);
  const statics = await caches.open(STATIC_CACHE);
  for (const name of oldNames) {
    const old = await caches.open(name);
    for (const request of await old.keys()) {
      const url = new URL(request.url);
      const target = url.pathname === "/kasir" ? pages : url.pathname.endsWith(".html") || url.pathname.endsWith(".webmanifest") ? null : statics;
      if (target && !(await target.match(request))) await target.put(request, await old.match(request));
    }
  }
}

// Pesan dari aplikasi:
//  - CACHE_KASIR : simpan /kasir sekarang. Perlu karena kasir sering dibuka lewat
//                  <Link> (navigasi sisi klien), yang tidak lewat handler navigate.
//  - CLEAR_PAGES : logout, hapus salinan halaman
self.addEventListener("message", (event) => {
  if (event.data?.type === "CACHE_KASIR") {
    event.waitUntil(cacheKasir().catch(() => {}));
    return;
  }
  if (event.data?.type === "CLEAR_PAGES") {
    event.waitUntil(caches.delete(PAGE_CACHE).then(() => caches.open(PAGE_CACHE))
      .then((c) => c.addAll([OFFLINE_URL, "/manifest.webmanifest"])));
  }
});

const isKasirPage = (url) => url.pathname === "/kasir";

async function trimCache(name, max) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

/** Navigasi: jaringan dulu; /kasir disimpan untuk offline. */
async function handleNavigation(request) {
  const url = new URL(request.url);
  try {
    const response = await fetch(request);
    // Jangan simpan redirect (mis. ke /login karena belum masuk) atau error
    if (isKasirPage(url) && response.ok && !response.redirected) {
      const cache = await caches.open(PAGE_CACHE);
      await cache.put("/kasir", response.clone());
    }
    return response;
  } catch {
    const cache = await caches.open(PAGE_CACHE);
    if (isKasirPage(url)) {
      const cached = await cache.match("/kasir");
      if (cached) return cached;
    }
    return (await cache.match(OFFLINE_URL)) ?? Response.error();
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok || response.type === "opaque") cache.put(request, response.clone());
  return response;
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response.ok || response.type === "opaque") {
        cache.put(request, response.clone()).then(() => trimCache(cacheName, MEDIA_LIMIT));
      }
      return response;
    })
    .catch(() => cached ?? Response.error());
  return cached ?? network;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  if (request.mode === "navigate" && url.origin === self.location.origin) {
    event.respondWith(handleNavigation(request));
    return;
  }

  if (url.origin === self.location.origin && url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
    return;
  }

  if (url.origin === self.location.origin && url.pathname.startsWith("/images/pustaka/")) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
    return;
  }

  if (url.pathname.includes("/api/media/") || (url.origin === self.location.origin && url.pathname === "/_next/image")) {
    event.respondWith(staleWhileRevalidate(request, MEDIA_CACHE));
    return;
  }

  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
  }
  // Sisanya (API, analytics, dll) langsung ke jaringan tanpa campur tangan.
});
