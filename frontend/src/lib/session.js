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
// ============================================================

// Id user pemilik cookie. Cookie dipakai bersama semua tab, sedangkan
// sessionStorage per tab: dipakai mengenali tab yang akunnya sudah diganti.
const OWNER_KEY = "kasirai_owner";
// Logout saat offline: cookie belum bisa dihapus, diulang saat online.
const LOGOUT_KEY = "kasirai_logout_pending";

const TIMEOUT_MS = 8000;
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

/** Penyimpanan yang sedang dipakai: localStorage kalau sesi "diingat". */
const activeStore = () => (read("localStorage", "user") ? "localStorage" : "sessionStorage");

export function getStoredUserRaw() {
  return hasWindow() ? read(activeStore(), "user") : null;
}

function storedUserId() {
  try { return JSON.parse(getStoredUserRaw())?.id ?? null; } catch { return null; }
}

/** Simpan ulang data user (mis. setelah GET /me). Tidak menghidupkan sesi yang sudah keluar. */
export function setStoredUser(user) {
  if (getStoredUserRaw()) write(activeStore(), "user", JSON.stringify(user));
}

/** "ok" | "none" (belum login) | "other" (akun lain sudah masuk lewat tab lain). */
export function sessionState() {
  if (!getStoredUserRaw()) return "none";
  const owner = read("localStorage", OWNER_KEY);
  return owner && owner !== String(storedUserId()) ? "other" : "ok";
}

/** Buang data sesi tab ini saja, cookie (milik akun lain) tidak disentuh. */
export function dropTabSession() {
  write("sessionStorage", "token", null);
  write("sessionStorage", "user", null);
}

// Semua panggilan cookie diantrekan supaya urutannya pasti (mis. logout
// tertunda tidak menghapus cookie hasil login yang baru).
let queue = Promise.resolve();
const enqueue = (task) => (queue = queue.catch(() => {}).then(task));

async function send(url, method, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method,
      headers: { "X-Requested-With": "XMLHttpRequest", "Content-Type": "application/json", Accept: "application/json" },
      body: body && JSON.stringify(body),
      cache: "no-store",
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

const createCookie = (token, remember) => send("/api/session", "POST", { token, remember });

async function deleteCookie() {
  const ok = await send("/api/session", "DELETE");
  if (ok) write("localStorage", LOGOUT_KEY, null);
  return ok;
}

/**
 * saveSession, dipanggil setelah login/register. Token hanya lewat memori.
 * @param {boolean} remember true = tetap masuk di perangkat ini (30 hari)
 */
export async function saveSession(token, user, remember = false) {
  if (!hasWindow()) return;
  if (!(await enqueue(() => createCookie(token, remember)))) {
    throw new Error("Tidak bisa menyimpan sesi. Periksa koneksi lalu coba masuk lagi.");
  }
  for (const store of ["sessionStorage", "localStorage"]) {
    write(store, "token", null);
    write(store, "user", null);
  }
  write(remember ? "localStorage" : "sessionStorage", "user", JSON.stringify(user));
  write("localStorage", OWNER_KEY, String(user?.id));
  write("localStorage", LOGOUT_KEY, null);
}

/**
 * endSession, keluar: data user dibuang, lalu tunggu cookie terhapus.
 * @param {boolean} retry true = kalau gagal (offline), ulangi saat online.
 *   false untuk tab yang memang belum login, supaya sesi tab lain tidak ikut dicabut.
 */
export async function endSession({ retry = true } = {}) {
  if (!hasWindow()) return;
  for (const store of ["sessionStorage", "localStorage"]) {
    write(store, "token", null);
    write(store, "user", null);
  }
  write("localStorage", OWNER_KEY, null);
  if (retry) write("localStorage", LOGOUT_KEY, "1");
  await enqueue(deleteCookie);
}

/** Selesaikan logout offline: cabut token di server, lalu hapus cookie. */
function flushLogout() {
  return enqueue(async () => {
    if (!read("localStorage", LOGOUT_KEY) || getStoredUserRaw()) return;
    await send("/api/backend/logout", "POST");
    await deleteCookie();
  });
}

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

  const remembered = read("localStorage", "token");
  const token = remembered ?? read("sessionStorage", "token");
  if (!token) return Promise.resolve();

  migrating = enqueue(async () => {
    // Bisa saja sudah logout selagi menunggu giliran
    if ((read("localStorage", "token") ?? read("sessionStorage", "token")) !== token) return;
    if (!(await createCookie(token, !!remembered))) {
      retryAt = Date.now() + RETRY_MS;
      return;
    }
    write("localStorage", "token", null);
    write("sessionStorage", "token", null);
    const id = storedUserId();
    if (id !== null) write("localStorage", OWNER_KEY, String(id));
  }).finally(() => { migrating = null; });
  return migrating;
}

if (hasWindow()) {
  window.addEventListener("online", () => {
    retryAt = 0;
    flushLogout();
    migrateLegacySession();
  });
  flushLogout();
}
