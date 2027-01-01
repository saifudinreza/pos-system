// ============================================================
// route.js, alamat lama pengirim struk WhatsApp.
//
// Struk sekarang dikirim backend (POST /api/orders/{id}/receipt).
// Alamat ini hanya memberi pesan jelas ke aplikasi kasir versi lama
// yang masih tersimpan di perangkat.
// ============================================================

import { NextResponse } from "next/server";

export function POST() {
  return NextResponse.json(
    { status: false, reason: "Aplikasi perlu diperbarui. Muat ulang halaman kasir." },
    { status: 410 }
  );
}
