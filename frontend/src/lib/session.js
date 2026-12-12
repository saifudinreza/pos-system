// ============================================================
// session.js, tempat token & data user login disimpan di browser
//
// Dua mode:
//  - Biasa (default): sessionStorage + cookie sesi. Tutup tab/browser =
//    otomatis logout (perilaku lama, aman untuk komputer bersama).
//  - "Tetap masuk di perangkat ini": localStorage + cookie 30 hari. Dipakai
//    kasir offline: aplikasi bisa ditutup-buka tanpa internet dan tetap login
//    (login ulang butuh internet). Dicentang di halaman login.
//
// Cookie dibaca middleware.js (route guard), token dibaca axios.js (Bearer).
// Semua baca/tulis token lewat file ini supaya dua mode itu tidak bercampur.
// ============================================================

const REMEMBER_DAYS = 30;

const hasWindow = () => typeof window !== "undefined";

/** Penyimpanan yang sedang dipakai: localStorage kalau sesi "diingat". */
function activeStore() {
  if (!hasWindow()) return null;
  try {
    if (window.localStorage.getItem("token")) return window.localStorage;
  } catch { /* mode private tertentu melempar error */ }
  return window.sessionStorage;
}

export function getToken() {
  return activeStore()?.getItem("token") ?? null;
}

export function getStoredUserRaw() {
  return activeStore()?.getItem("user") ?? null;
}

/** Simpan ulang data user (mis. setelah GET /me) di penyimpanan yang aktif. */
export function setStoredUser(user) {
  activeStore()?.setItem("user", JSON.stringify(user));
}

export function isRemembered() {
  if (!hasWindow()) return false;
  try { return !!window.localStorage.getItem("token"); } catch { return false; }
}

/**
 * saveSession, simpan token + user setelah login/register.
 * @param {boolean} remember true = tetap masuk di perangkat ini (localStorage + cookie 30 hari)
 */
export function saveSession(token, user, remember = false) {
  if (!hasWindow()) return;
  clearSession();
  const store = remember ? window.localStorage : window.sessionStorage;
  store.setItem("token", token);
  store.setItem("user", JSON.stringify(user));
  if (token) {
    const maxAge = remember ? `; max-age=${REMEMBER_DAYS * 24 * 60 * 60}` : "";
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `token=${token}; path=/; SameSite=Lax${maxAge}${secure}`;
  }
}

/** clearSession, hapus token dari kedua mode + cookie (logout / 401). */
export function clearSession() {
  if (!hasWindow()) return;
  for (const store of [window.sessionStorage, window.localStorage]) {
    try {
      store.removeItem("token");
      store.removeItem("user");
    } catch { /* abaikan */ }
  }
  document.cookie = "token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax";
}
