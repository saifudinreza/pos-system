// ============================================================
// /api/session, simpan dan hapus token di cookie HttpOnly
//
// POST   { token, remember, userId }  setelah login/register, atau menukar sesi lama
// DELETE                              logout atau token ditolak backend (401)
//
// Token tidak pernah dikirim balik dan tidak ditulis ke log.
// ============================================================

import { NextResponse } from "next/server";
import { COOKIE, LEGACY_COOKIE, USER_COOKIE, TOKEN_SHAPE, isForged, forbidden } from "@/lib/sessionServer";

const REMEMBER_SECONDS = 30 * 24 * 60 * 60;

const reply = (body, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const expire = (response, name) => response.cookies.set(name, "", { path: "/", maxAge: 0 });

export async function POST(request) {
  if (isForged(request)) return forbidden();

  const body = await request.json().catch(() => null);
  if (typeof body?.token !== "string" || !TOKEN_SHAPE.test(body.token)) {
    return reply({ message: "Sesi tidak valid." }, 422);
  }

  const proto = request.headers.get("x-forwarded-proto") ?? request.nextUrl.protocol;
  const options = {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: proto.startsWith("https"),
    // Tanpa "Tetap masuk" = cookie sesi, hilang saat browser ditutup
    ...(body.remember === true && { maxAge: REMEMBER_SECONDS }),
  };
  const response = reply({ ok: true });
  response.cookies.set(COOKIE, body.token, options);
  if (Number.isInteger(body.userId)) response.cookies.set(USER_COOKIE, String(body.userId), options);
  else expire(response, USER_COOKIE);
  expire(response, LEGACY_COOKIE);
  return response;
}

export async function DELETE(request) {
  if (isForged(request)) return forbidden();

  const response = reply({ ok: true });
  [COOKIE, USER_COOKIE, LEGACY_COOKIE].forEach((name) => expire(response, name));
  return response;
}
