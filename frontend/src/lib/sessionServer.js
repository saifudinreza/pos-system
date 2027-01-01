// ============================================================
// sessionServer.js, aturan cookie sesi dan anti-CSRF di sisi server Next.js.
// Dipakai middleware.js (proxy /api/backend) dan app/api/session/route.js.
//
// Cookie sesi bernama "sesi" (HttpOnly). "token" adalah cookie lama buatan
// JavaScript: masih dibaca supaya sesi lama tidak putus, dan dihapus begitu
// ditukar. Namanya sengaja dibedakan: kalau deploy dikembalikan, kode lama
// tidak melihat cookie HttpOnly yang tidak bisa dia hapus (redirect tanpa henti).
// ============================================================

export const COOKIE = "sesi";
export const LEGACY_COOKIE = "token";
/** Id user pemilik cookie "sesi", untuk menolak tab yang akunnya sudah diganti. */
export const USER_COOKIE = "sesi_user";

/** Bentuk token Sanctum: "id|acak". */
export const TOKEN_SHAPE = /^\d+\|[A-Za-z0-9]+$/;

const valid = (request, name) => {
  const value = request.cookies.get(name)?.value;
  return value && TOKEN_SHAPE.test(value) ? value : null;
};

/** Token dari cookie. Cookie lama didahulukan: kalau masih ada, dia yang terbaru. */
export const readToken = (request) => valid(request, LEGACY_COOKIE) ?? valid(request, COOKIE);

/** true = cookie dipakai milik akun lain daripada yang disebut tab pengirim. */
export function isOtherUser(request) {
  if (valid(request, LEGACY_COOKIE)) return false; // sesi versi lama, tanpa id
  const owner = request.cookies.get(USER_COOKIE)?.value;
  const sender = request.headers.get("x-sikasir-user");
  return !!owner && !!sender && owner !== sender;
}

/**
 * Anti-CSRF untuk request yang mengubah data: wajib ada header khusus (situs
 * lain tidak bisa mengirimnya tanpa izin CORS) dan asalnya sama.
 */
export function isForged(request) {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return false;
  if (request.headers.get("x-sikasir") !== "1") return true;

  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return true;

  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host !== request.headers.get("host");
  } catch {
    return true; // mis. Origin: null
  }
}

export const forbidden = () =>
  Response.json({ message: "Permintaan ditolak." }, { status: 403, headers: { "Cache-Control": "no-store" } });
