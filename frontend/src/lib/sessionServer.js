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

/** Bentuk token Sanctum: "id|acak". */
export const TOKEN_SHAPE = /^\d+\|[A-Za-z0-9]+$/;

/** Token dari cookie. Cookie lama didahulukan: kalau masih ada, dia yang terbaru. */
export function readToken(request) {
  return [LEGACY_COOKIE, COOKIE]
    .map((name) => request.cookies.get(name)?.value)
    .find((value) => value && TOKEN_SHAPE.test(value)) ?? null;
}

/**
 * Anti-CSRF untuk request yang mengubah data: wajib ada header khusus (situs
 * lain tidak bisa mengirimnya tanpa izin CORS) dan asalnya sama.
 */
export function isForged(request) {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return false;
  if (request.headers.get("x-requested-with") !== "XMLHttpRequest") return true;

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

export const forbidden = () => Response.json({ message: "Permintaan ditolak." }, { status: 403 });
