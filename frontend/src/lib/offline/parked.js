// Pesanan yang disimpan sementara (#96). Disimpan di perangkat per toko,
// jadi jalan saat offline dan tidak terlihat oleh akun toko lain.

import { db } from "@/lib/offline/db";

export async function listParked(tenantId) {
  if (!tenantId) return [];
  const rows = await db.parked.where("tenant_id").equals(tenantId).toArray();
  return rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function parkCart(tenantId, { items, customerPhone, notes, discount }, name = "") {
  if (!tenantId) throw new Error("Akun ini tidak punya toko.");
  return db.parked.add({
    tenant_id: tenantId,
    name: name.trim(),
    items,
    customerPhone,
    notes,
    discount,
    created_at: new Date().toISOString(),
  });
}
