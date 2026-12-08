// qrisService.js, foto QRIS statis milik toko (pembayaran manual di kasir)
//   POST   /api/tenant/qris  → unggah / ganti (admin & developer)
//   DELETE /api/tenant/qris  → hapus
// URL gambarnya dibaca dari user.qris_image_url (GET /me), jadi kasir ikut melihat.
import api from "@/lib/axios";

const qrisService = {
  upload: async (file) => {
    const form = new FormData();
    form.append("image", file);
    const { data } = await api.post("/tenant/qris", form);
    return data;
  },

  remove: async () => {
    const { data } = await api.delete("/tenant/qris");
    return data;
  },
};

export default qrisService;
