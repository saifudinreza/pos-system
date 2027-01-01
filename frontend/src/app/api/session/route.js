// ============================================================
// /api/session, simpan dan hapus token di cookie HttpOnly
//
// POST   { token, remember }  setelah login/register, atau menukar sesi lama
// DELETE                      logout atau token ditolak backend (401)
//
// Token tidak pernah dikirim balik dan tidak ditulis ke log.
// ============================================================

import { NextResponse } from "next/server";
import { COOKIE, LEGACY_COOKIE, TOKEN_SHAPE, isForged, forbidden } from "@/lib/sessionServer";

const REMEMBER_SECONDS = 30 * 24 * 60 * 60;

export async function POST(request) {
  if (isForged(request)) return forbidden();

  const body = await request.json().catch(() => null);
  if (typeof body?.token !== "string" || !TOKEN_SHAPE.test(body.token)) {
    return NextResponse.json({ message: "Sesi tidak valid." }, { status: 422 });
  }

  const proto = request.headers.get("x-forwarded-proto") ?? request.nextUrl.protocol;
  const response = NextResponse.json({ ok: true });
  response.cookies.set(COOKIE, body.token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: proto.startsWith("https"),
    // Tanpa "Tetap masuk" = cookie sesi, hilang saat browser ditutup
    ...(body.remember === true && { maxAge: REMEMBER_SECONDS }),
  });
  response.cookies.set(LEGACY_COOKIE, "", { path: "/", maxAge: 0 });
  return response;
}

export async function DELETE(request) {
  if (isForged(request)) return forbidden();

  const response = NextResponse.json({ ok: true });
  response.cookies.set(COOKIE, "", { path: "/", maxAge: 0 });
  response.cookies.set(LEGACY_COOKIE, "", { path: "/", maxAge: 0 });
  return response;
}
