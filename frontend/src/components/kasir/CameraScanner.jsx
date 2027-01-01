"use client";

// Scan barcode lewat kamera HP memakai BarcodeDetector bawaan browser (#99).
// Di-mount hanya saat dialognya terbuka: kamera mati saat komponen dilepas.

import { useEffect, useRef, useState } from "react";
import { createScanGate } from "@/lib/barcode";

export default function CameraScanner({ onScan }) {
  const videoRef = useRef(null);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const [error, setError] = useState("");

  useEffect(() => {
    const gate = createScanGate();
    let stopped = false, stream = null, timer = null;
    const stopStream = () => stream?.getTracks().forEach((t) => t.stop());

    const start = async () => {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      // Dialog sudah ditutup saat izin kamera masih ditanyakan
      if (stopped) { stopStream(); return; }
      const video = videoRef.current;
      video.srcObject = stream;
      await video.play();
      const detector = new window.BarcodeDetector();
      const tick = async () => {
        try {
          const [hit] = await detector.detect(video);
          if (!stopped && hit?.rawValue && gate(hit.rawValue, Date.now())) onScanRef.current(hit.rawValue);
        } catch { /* frame belum siap */ }
        if (!stopped) timer = setTimeout(() => void tick(), 200);
      };
      await tick();
    };
    start().catch(() => {
      stopStream();
      if (!stopped) setError("Kamera tidak bisa dibuka. Izinkan akses kamera di browser, lalu coba lagi.");
    });

    return () => {
      stopped = true;
      clearTimeout(timer);
      stopStream();
    };
  }, []);

  return error ? (
    <p role="alert" className="text-sm font-semibold text-danger">{error}</p>
  ) : (
    <div className="space-y-2">
      <video ref={videoRef} muted playsInline aria-label="Tampilan kamera" className="w-full max-h-[55vh] rounded-2xl bg-brand-black object-cover" />
      <p className="text-sm text-center text-brand-muted">Arahkan kamera ke barcode produk.</p>
    </div>
  );
}
