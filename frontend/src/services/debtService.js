// ============================================================
// debtService.js, Kasbon (utang pelanggan) dan cicilannya
//
//   GET  /api/debts                  → pelanggan yang masih berutang
//   GET  /api/customers/{id}/debts   → pesanan kasbon + riwayat cicilan
//   POST /api/debts/{order}/payments → catat cicilan
//
// Admin, kasir & developer.
// ============================================================

import api from "@/lib/axios";

const debtService = {
  getAll: async () => {
    const { data } = await api.get("/debts");
    return data;
  },

  getByCustomer: async (customerId) => {
    const { data } = await api.get(`/customers/${customerId}/debts`);
    return data.data;
  },

  // client_key: kiriman ulang dengan kunci yang sama tidak tercatat dua kali
  pay: async (orderId, payload) => {
    const { data } = await api.post(`/debts/${orderId}/payments`, payload);
    return data;
  },
};

export default debtService;
