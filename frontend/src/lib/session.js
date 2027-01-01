// ============================================================
// session.js, sesi login di browser
//
// Token TIDAK disimpan JavaScript. Dia ada di cookie HttpOnly yang dibuat
// /api/session. Di storage hanya ada data user, dan itu yang menentukan
// "sudah login atau belum":
//  - Biasa (default): sessionStorage + cookie sesi. Tutup tab/browser =
//    otomatis logout (aman untuk komputer bersama).
//  - "Tetap masuk di perangkat ini": localStorage + cookie 30 hari. Dipakai
//    kasir offline: aplikasi bisa ditutup-buka tanpa internet dan tetap login.
//
// Cookie dipakai bersama semua tab, jadi tiap tab mengingat akunnya sendiri
// dan tidak mengirim apa pun kalau akun di perangkat sudah diganti.
// ============================================================

const OWNER_KEY = "kasirai_owner";            // id user pemilik cookie
const LOGOUT_KEY = "kasirai_logout_pending";  // logout offline yang belum selesai
const PROBE_KEY = "kasirai_tes";
const CHANNEL = "kasirai_sesi";
// Pengganti token lama di localStorage: bukan token, hanya supaya tab yang masih
// menjalankan versi lama tetap menemukan data user (dan toko) yang benar.
const PLACEHOLDER = "cookie";

const TIMEOUT_MS = 8000;
const COLD_START_MS = 70 * 1000; // Render gratis bisa butuh hampir semenit untuk bangun
const ADOPT_MS = 300;
const RETRY_MS = 30 * 1000;

const hasWindow = () => typeof window !== "undefined";

function read(store, key) {
  try { return window[store].getItem(key); } catch { return null; } // mode private tertentu melempar error
}
function write(store, key, value) {
  try {
    if (value === null) window[store].removeItem(key);
    else window[store].setItem(key, value);
  } catch { /* abaikan */ }
}
function canStore(store) {
  try {
    window[store].setItem(PROBE_KEY, "1");
    window[store].removeItem(PROBE_KEY);
    return true;
  } catch {
    return false;
  }
}

/** Penyimpanan yang sedang dipakai: localStorage kalau sesi "diingat". */
const activeStore = () => (read("localStorage", "user") ? "localStorage" : "sessionStorage");

export function getStoredUserRaw() {
  return hasWindow() ? read(activeStore(), "user") : null;
}

function userIdIn(raw) {
  try { return JSON.parse(raw)?.id ?? null; } catch { return null; }
}

// Akun tab ini, diingat sejak halaman dimuat atau sejak login
let tabUserId = hasWindow() ? userIdIn(getStoredUserRaw()) : null;
export const getTabUserId = () => tabUserId;

/** "ok" | "none" (belum login) | "other" (akun di perangkat sudah diganti). */
export function sessionState() {
  const raw = getStoredUserRaw();
  const id = userIdIn(raw);
  const owner = hasWindow() ? read("localStorage", OWNER_KEY) : null;
  if (tabUserId === null) tabUserId = id;
  if (tabUserId !== null && ((owner && owner !== String(tabUserId)) || (id !== null && id !== tabUserId))) {
    return "other";
  }
  return raw ? "ok" : "none";
}

/** Simpan ulang data user (mis. setelah GET /me). Tidak menghidupkan sesi yang sudah keluar. */
export function setStoredUser(user) {
  if (sessionState() === "ok" && user?.id === tabUserId) write(activeStore(), "user", JSON.stringify(user));
}

/** Buang data sesi tab ini saja, cookie (mungkin milik akun lain) tidak disentuh. */
export function dropTabSession() {
  write("sessionStorage", "token", null);
  write("sessionStorage", "user", null);
}

/** Ke form login tanpa menghapus cookie. ganti=1 membuat middleware tidak memantulkan balik. */
export function goToLogin() {
  dropTabSession();
  window.location.href = "/login?ganti=1";
}

// Semua panggilan cookie diantrekan supaya urutannya pasti (mis. logout
// tertunda tidak menghapus cookie hasil login yang baru).
let queue = Promise.resolve();
const enqueue = (task) => (queue = queue.catch(() => {}).then(task));

/** fetch dengan batas waktu; null kalau gagal. keepalive: tetap terkirim walau pindah halaman. */
async function send(url, { method = "GET", body, headers, timeout = TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(url, {
      method,
      headers: { "X-SiKasir": "1", "Content-Type": "application/json", Accept: "application/json", ...headers },
      body: body && JSON.stringify(body),
      cache: "no-store",
      keepalive: method !== "GET",
      signal: controller.signal,
    });
    return res.ok ? res : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const createCookie = async (token, remember, userId) =>
  !!(await send("/api/session", { method: "POST", body: { token, remember, userId } }));

async function deleteCookie() {
  const ok = !!(await send("/api/session", { method: "DELETE" }));
  if (ok) write("localStorage", LOGOUT_KEY, null);
  return ok;
}

/**
 * Cabut token di server (Sanctum). Tidak ditunggu tampilan; batas waktunya
 * panjang supaya server yang sedang bangun tetap menerimanya.
 */
export function revokeToken(userId = tabUserId) {
  send("/api/backend/logout", {
    method: "POST",
    headers: userId ? { "X-SiKasir-User": String(userId) } : {},
    timeout: COLD_START_MS,
  }).catch(() => {});
}

/**
 * saveSession, dipanggil setelah login/register. Token hanya lewat memori.
 * @param {boolean} remember true = tetap masuk di perangkat ini (30 hari)
 */
export async function saveSession(token, user, remember = false) {
  if (!hasWindow()) return;
  const store = remember ? "localStorage" : "sessionStorage";
  if (!canStore(store)) {
    throw new Error("Penyimpanan browser diblokir. Izinkan data situs, lalu coba masuk lagi.");
  }

  // Tandai pemilik baru SEBELUM cookie berganti, supaya tab lain langsung berhenti
  const owner = read("localStorage", OWNER_KEY);
  const pending = read("localStorage", LOGOUT_KEY);
  write("localStorage", OWNER_KEY, String(user?.id));
  write("localStorage", LOGOUT_KEY, null);
  if (!(await enqueue(() => createCookie(token, remember, user?.id)))) {
    write("localStorage", OWNER_KEY, owner);
    write("localStorage", LOGOUT_KEY, pending);
    throw new Error("Tidak bisa menyimpan sesi. Periksa koneksi lalu coba masuk lagi.");
  }

  for (const s of ["sessionStorage", "localStorage"]) {
    write(s, "token", null);
    write(s, "user", null);
  }
  write(store, "user", JSON.stringify(user));
  tabUserId = user?.id ?? null;
}

let ending = null;
/** Logout yang sedang berjalan (kalau ada). */
export const pendingLogout = () => ending ?? Promise.resolve();

/**
 * endSession, keluar: data user dibuang, lalu tunggu cookie terhapus.
 * @returns {Promise<boolean>} false = cookie belum terhapus, atau milik akun lain
 */
export function endSession() {
  if (!hasWindow()) return Promise.resolve(true);
  if (sessionState() === "other") {
    dropTabSession();
    return Promise.resolve(false);
  }
  const userId = tabUserId;
  for (const store of ["sessionStorage", "localStorage"]) {
    write(store, "token", null);
    write(store, "user", null);
  }
  write("localStorage", OWNER_KEY, null);
  write("localStorage", LOGOUT_KEY, String(userId ?? 0)); // dihapus kalau cookie sudah terhapus
  tabUserId = null;
  ending = enqueue(deleteCookie).finally(() => { ending = null; });
  return ending;
}

/** Selesaikan logout offline: cabut token di server, lalu hapus cookie. */
function flushLogout() {
  return enqueue(async () => {
    const userId = read("localStorage", LOGOUT_KEY);
    // Sudah ada yang masuk lagi: cookie sekarang miliknya
    if (!userId || read("localStorage", OWNER_KEY) || getStoredUserRaw()) return;
    revokeToken(Number(userId));
    await deleteCookie();
  });
}

// ── Tab baru tanpa "Tetap masuk" ───────────────────────────

const channel = hasWindow() && typeof window.BroadcastChannel === "function"
  ? new window.BroadcastChannel(CHANNEL)
  : null;

// Tab yang sudah login menjawab dengan data user saja, tidak pernah token
channel?.addEventListener("message", ({ data }) => {
  if (data?.type === "tanya" && sessionState() === "ok") {
    channel.postMessage({ type: "user", user: JSON.parse(getStoredUserRaw()) });
  }
});

function askOtherTabs() {
  return new Promise((resolve) => {
    const done = (user) => {
      clearTimeout(timer);
      channel.removeEventListener("message", listen);
      resolve(user);
    };
    const listen = ({ data }) => { if (data?.type === "user") done(data.user); };
    const timer = setTimeout(() => done(null), ADOPT_MS);
    channel.addEventListener("message", listen);
    channel.postMessage({ type: "tanya" });
  });
}

let adopting = null;

/**
 * adoptSession, tab baru ikut sesi tab lain yang masih terbuka. Hanya kalau
 * pemilik cookie (GET /me) sama dengan akun di tab yang menjawab.
 */
export function adoptSession() {
  if (!channel || tabUserId !== null) return Promise.resolve(false);
  adopting ??= (async () => {
    const other = await askOtherTabs();
    if (!other?.id) return false;
    const res = await send("/api/backend/me", { timeout: COLD_START_MS });
    const body = await res?.json().catch(() => null);
    const me = body?.data ?? body;
    const owner = read("localStorage", OWNER_KEY);
    if (me?.id !== other.id || (owner && owner !== String(me.id))) return false;
    write("sessionStorage", "user", JSON.stringify(me));
    if (!getStoredUserRaw()) return false;
    tabUserId = me.id;
    return true;
  })().finally(() => { adopting = null; });
  return adopting;
}

// ── Sesi dari versi lama ───────────────────────────────────

const legacyToken = (store) => {
  const value = read(store, "token");
  return value?.includes("|") ? value : null;
};

let migrating = null;
let retryAt = 0;

/**
 * Sesi dari versi lama masih menyimpan token di storage: tukar sekali ke cookie
 * HttpOnly, baru hapus dari storage. Gagal (offline) = token dibiarkan dan
 * dicoba lagi nanti; cookie lama tetap mengizinkan request sementara itu.
 */
export function migrateLegacySession() {
  if (migrating) return migrating;
  if (!hasWindow() || Date.now() < retryAt) return Promise.resolve();

  const remembered = legacyToken("localStorage");
  const store = remembered ? "localStorage" : "sessionStorage";
  const token = remembered ?? legacyToken("sessionStorage");
  if (!token || sessionState() === "other") return Promise.resolve();

  migrating = enqueue(async () => {
    // Bisa saja sudah logout selagi menunggu giliran
    if (read(store, "token") !== token) return;
    const id = userIdIn(read(store, "user"));
    const owner = read("localStorage", OWNER_KEY);
    if (id !== null) write("localStorage", OWNER_KEY, String(id));
    if (!(await createCookie(token, !!remembered, id))) {
      write("localStorage", OWNER_KEY, owner);
      retryAt = Date.now() + RETRY_MS;
      return;
    }
    if (remembered) write("localStorage", "token", PLACEHOLDER);
    write("sessionStorage", "token", null);
  }).finally(() => { migrating = null; });
  return migrating;
}

if (hasWindow()) {
  window.addEventListener("online", () => {
    retryAt = 0;
    flushLogout().catch(() => {});
    migrateLegacySession().catch(() => {});
  });
  flushLogout().catch(() => {});
}
