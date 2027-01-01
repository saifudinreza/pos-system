"use client";

// ============================================================
// useOrders.js, Hook untuk data pesanan (orders)
//
// Analogi: Ini seperti "buku pesanan digital",
// kasir/admin bisa lihat semua pesanan, filter per status,
// dan update status pesanan.
//
// Cara pakai:
//   const { orders, isLoading, updateStatus } = useOrders();
//   const { orders } = useOrders({ status: "pending" });
// ============================================================

import { useState, useEffect, useCallback, useRef } from "react";
import orderService from "@/services/orderService";
import { getErrorMessage } from "@/lib/utils";

// @param {Object} initialFilters
// @param {boolean} myOrdersOnly, jika true, hanya ambil order milik user login
export function useOrders(initialFilters = {}, myOrdersOnly = false) {
  const [orders, setOrders]       = useState([]);
  const [meta, setMeta]           = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError]         = useState(null);

  const [filters, setFilters] = useState({
    page:     1,
    per_page: 10,
    ...initialFilters,
  });

  // Filter terbaru, supaya refetch() sesudah aksi tidak memakai filter lama
  const filtersRef = useRef(filters);
  const lastRequest = useRef(0);

  const fetchOrders = useCallback(async () => {
    // Jawaban permintaan lama diabaikan
    const request = ++lastRequest.current;
    const current = filtersRef.current;
    setIsLoading(true);
    setError(null);
    try {
      // Pilih endpoint berdasarkan mode: semua order (admin) atau order saya (pelanggan)
      const data = myOrdersOnly
        ? await orderService.getMyOrders(current)
        : await orderService.getAll(current);
      if (request !== lastRequest.current) return;

      // Halaman ini sudah kosong (mis. sesudah aksi): mundur ke halaman terakhir
      if (data.meta && data.meta.current_page > data.meta.last_page) {
        setFilters((prev) => ({ ...prev, page: data.meta.last_page }));
        return;
      }

      setOrders(data.data ?? data);
      setMeta(data.meta ?? null);
    } catch (err) {
      if (request === lastRequest.current) setError(getErrorMessage(err));
    } finally {
      if (request === lastRequest.current) setIsLoading(false);
    }
  }, [myOrdersOnly]);

  useEffect(() => {
    filtersRef.current = filters;
    fetchOrders();
  }, [filters, fetchOrders]);

  const updateFilters = (newFilters) => {
    setFilters((prev) => ({ ...prev, ...newFilters, page: 1 }));
  };

  const goToPage = (page) => {
    setFilters((prev) => ({ ...prev, page }));
  };

  // --- UPDATE STATUS ORDER ---
  // Analogi: kasir stamp "LUNAS" atau "BATAL" di buku pesanan
  // Gagal dilempar ke pemanggil (ditampilkan lewat toast); daftar dimuat ulang olehnya
  const updateStatus = (id, status) => orderService.updateStatus(id, status);

  return {
    orders,
    meta,
    isLoading,
    error,
    filters,
    updateFilters,
    goToPage,
    refetch:      fetchOrders,
    updateStatus,
    clearError:   () => setError(null),
  };
}
