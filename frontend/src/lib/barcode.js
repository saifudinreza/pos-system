// Scan barcode di kasir (#99). SKU produk dipakai sebagai kode barcode.

export function findBySku(products, code) {
  const key = code.trim().toLowerCase();
  if (!key) return undefined;
  return (products ?? []).find((p) => (p.sku ?? "").toLowerCase() === key);
}

/**
 * Scanner USB/Bluetooth mengetik sangat cepat lalu menekan Enter. Ketikan
 * tangan punya jeda lebih panjang, jadi tidak dianggap scan.
 */
export function createKeyBuffer(maxGapMs = 100) {
  let chars = "", last = 0;
  return {
    /** @returns {string|null} kode hasil scan saat Enter, selain itu null */
    push(key, time) {
      if (time - last > maxGapMs) chars = "";
      last = time;
      if (key === "Enter") {
        const code = chars;
        chars = "";
        return code.length >= 2 ? code : null;
      }
      if (key.length === 1) chars += key;
      else if (key !== "Shift" && key !== "CapsLock") chars = "";
      return null;
    },
    active: () => chars !== "",
  };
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
