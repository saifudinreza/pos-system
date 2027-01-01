// Scan barcode di kasir (#99). SKU produk dipakai sebagai kode barcode.

export function findBySku(products, code) {
  const key = code.trim().toLowerCase();
  if (!key) return undefined;
  return (products ?? []).find((p) => (p.sku ?? "").toLowerCase() === key);
}

// Jeda antar tombol (ms). Scanner umumnya < 50; scanner lambat sampai 200.
const FAST_GAP = 50;
const SLOW_GAP = 200;

/**
 * Catat ketikan sampai Enter, supaya ketikan scanner bisa dibedakan dari
 * ketikan tangan.
 */
export function createKeyBuffer() {
  let keys = [], last = 0, lastTarget = null;

  /** Rentetan terakhir (termasuk Enter) yang jedanya tidak melebihi maxGap. */
  const run = (enterGap, maxGap) => {
    if (enterGap > maxGap || !keys.length) return { code: "", before: "" };
    let start = keys.length - 1;
    while (start > 0 && keys[start].gap <= maxGap) start--;
    return { code: keys.slice(start).map((k) => k.key).join(""), before: keys[start].before };
  };

  return {
    /**
     * @param before isi kolom isian sebelum tombol ini masuk
     * @returns {{fast: {code, before}, slow: {code, before}}|null} saat Enter
     */
    push(key, time, target = null, before = "") {
      if (key === "Shift" || key === "CapsLock") return null;
      const gap = time - last;
      last = time;
      if (target !== lastTarget || gap > SLOW_GAP) keys = [];
      lastTarget = target;
      if (key === "Enter") {
        const hit = { fast: run(gap, FAST_GAP), slow: run(gap, SLOW_GAP) };
        keys = [];
        return hit;
      }
      if (key.length === 1) keys.push({ key, gap, before });
      else keys = [];
      return null;
    },
    active: () => keys.length > 0,
  };
}

/**
 * Apakah Enter ini akhir dari sebuah scan? Di luar kolom isian tidak ada
 * ketikan yang perlu dilindungi; di dalam kolom syaratnya lebih ketat.
 * @returns {{code: string, before: string}|null}
 */
export function pickScan({ fast, slow }, { inField, inDialog, isKnown }) {
  if (!inField) return slow.code.length >= 2 ? slow : null;
  // Scanner lambat: hanya kalau kodenya memang SKU yang ada
  if (slow.code.length >= 6 && isKnown(slow.code)) return slow;
  if (fast.code.length >= 3) return fast;
  // Di dialog, deretan angka panjang dan cepat tetap dianggap barcode
  if (inDialog && /^\d{8,}$/.test(slow.code)) return slow;
  return null;
}

/** Kamera: kode yang terus terlihat hanya lolos sekali, sampai hilang selama holdMs. */
export function createScanGate(holdMs = 1500) {
  const seen = new Map();
  return (code, now) => {
    const fresh = !seen.has(code) || now - seen.get(code) > holdMs;
    seen.set(code, now);
    return fresh;
  };
}
