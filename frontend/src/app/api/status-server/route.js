// ============================================================
// GET /api/status-server, apakah backend Render sedang kena limit?
//
// Kenapa lewat server Next.js, bukan langsung dari browser: saat kuota gratis
// habis, Render membalas 503 TANPA header CORS, jadi browser hanya melihat
// "Network Error" dan tidak bisa membedakan limit dari internet putus.
//
// Balasan: { status: "limit" | "ok" | "unknown" }
//   limit   = Render menangguhkan service (header x-render-routing: suspend...)
//   ok      = Laravel menjawab /up
//   unknown = cold start, timeout, atau error lain (jangan tampilkan peringatan)
//
// Dikecualikan dari matcher middleware.js supaya pengunjung tanpa login bisa memanggilnya.
// ============================================================

import { getBackendOrigin } from "@/lib/warmup";

export const dynamic = "force-dynamic";

async function readStatus() {
  const origin = getBackendOrigin();
  if (!origin) return "unknown";
  try {
    const res = await fetch(`${origin}/up`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (res.headers.get("x-render-routing")?.startsWith("suspend")) return "limit";
    return res.ok ? "ok" : "unknown";
  } catch {
    return "unknown";
  }
}

export async function GET() {
  // Cache 1 menit di CDN Vercel: banyak pengunjung = tetap satu pengecekan
  return Response.json(
    { status: await readStatus() },
    { headers: { "Cache-Control": "public, max-age=0, s-maxage=60" } }
  );
}
