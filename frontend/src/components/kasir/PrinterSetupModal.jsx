"use client";

/**
 * PrinterSetupModal, Pilih printer thermal Bluetooth (khusus aplikasi Android).
 *
 * Menampilkan perangkat yang sudah di-pair di HP, ukuran kertas 58/80mm,
 * lalu menyimpan pilihan di perangkat (localStorage) lewat savePrinter().
 */
import { useEffect, useState } from "react";
import {
  getSavedPrinter,
  listPairedPrinters,
  printerErrorMessage,
  savePrinter,
} from "@/lib/printer/native";

export default function PrinterSetupModal({ open, onClose, onSaved }) {
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState("");
  const [paper, setPaper]     = useState(() => getSavedPrinter()?.paper ?? 58);
  const saved = open ? getSavedPrinter() : null;

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      setDevices(await listPairedPrinters());
    } catch (err) {
      setError(printerErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) load();
  }, [open]);

  if (!open) return null;

  const choose = (device) => {
    const printer = { address: device.address, name: device.name, paper };
    savePrinter(printer);
    onSaved?.(printer);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" style={{ background: "rgba(10,10,10,0.7)" }}>
      <div className="bg-white border-2 border-brand-black w-full max-w-sm flex flex-col max-h-[85vh]"
        style={{ boxShadow: "6px 6px 0 var(--shadow)" }}>
        <div className="px-5 py-4 bg-brand-yellow border-b-2 border-brand-black shrink-0">
          <h3 className="font-black text-lg font-grotesk">Pilih Printer Struk</h3>
          <p className="text-xs text-brand-black/70 mt-0.5">
            Printer thermal Bluetooth harus di-pair dulu lewat Pengaturan &gt; Bluetooth di HP.
          </p>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto">
          <div>
            <p className="text-xs font-bold mb-1.5">Ukuran kertas</p>
            <div className="flex gap-2">
              {[58, 80].map((size) => (
                <button key={size} type="button" onClick={() => setPaper(size)}
                  className={`flex-1 py-2 text-sm font-black border-2 border-brand-black ${paper === size ? "bg-brand-black text-white" : "bg-white"}`}>
                  {size} mm
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <p className="text-xs font-bold">Perangkat ter-pair</p>
              <button type="button" onClick={load} disabled={loading}
                className="text-xs font-bold underline disabled:opacity-50">
                {loading ? "Memuat..." : "Muat ulang"}
              </button>
            </div>

            {error && (
              <p className="text-xs font-semibold text-red-700 bg-red-50 border border-red-300 px-2 py-1.5 mb-2">{error}</p>
            )}

            {!loading && !error && devices.length === 0 && (
              <p className="text-xs text-brand-black/60 border border-dashed border-brand-black/30 px-3 py-4 text-center">
                Belum ada perangkat Bluetooth yang di-pair.
              </p>
            )}

            <ul className="space-y-2">
              {devices.map((d) => (
                <li key={d.address}>
                  <button type="button" onClick={() => choose(d)}
                    className="w-full text-left px-3 py-2.5 border-2 border-brand-black bg-white hover:bg-brand-text/10"
                    style={{ boxShadow: "2px 2px 0 var(--shadow)" }}>
                    <span className="block text-sm font-black truncate">
                      {d.name}
                      {saved?.address === d.address && <span className="ml-2 text-[10px] font-bold text-green-700">(dipakai)</span>}
                    </span>
                    <span className="block text-[11px] font-mono text-brand-black/50">{d.address}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="p-4 border-t-2 border-brand-black bg-brand-cream shrink-0">
          <button type="button" onClick={onClose}
            className="w-full py-2.5 font-black text-sm border-2 border-brand-black bg-white"
            style={{ boxShadow: "2px 2px 0 var(--shadow)" }}>
            Batal
          </button>
        </div>
      </div>
    </div>
  );
}
