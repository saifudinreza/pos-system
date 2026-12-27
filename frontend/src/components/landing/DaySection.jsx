// ============================================================
// DaySection (#fitur), satu hari di toko contoh "Kopi Senja"
//
// Fitur diceritakan menurut jam kejadiannya, dalam bentuk halaman buku
// kas: kolom jam, garis merah, cerita, lalu bukti tampilannya. Baris
// terakhir (laporan) sengaja paling besar karena itu janji di hero.
// Semua klaim sesuai fitur yang ada; angkanya fiktif tapi saling cocok:
// kas 300.000 + 980.000 - 40.000 = 1.240.000, laba 1.116.000 / 2.480.000 = 45%.
// ============================================================

import { container, headingClass } from "./theme";

const ORDERS = [["Sen", 52], ["Sel", 47], ["Rab", 61], ["Kam", 58], ["Jum", 79], ["Sab", 100], ["Min", 88]];

/** Daftar "nama ... angka" bergaris. Baris `total` ditebalkan. */
function Lines({ rows, className = "" }) {
  return (
    <dl className={className}>
      {rows.map(({ label, value, total, tone = "" }) => (
        <div
          key={label}
          className={`flex justify-between gap-4 py-2 ${total ? "border-t-2 border-lp-forest text-xl font-bold" : "border-t border-lp-line first:border-t-0"}`}
        >
          <dt>{label}</dt>
          <dd className={`whitespace-nowrap text-right ${tone}`}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function WhatsAppReceipt() {
  return (
    <div className="ml-auto max-w-[340px] rounded-[14px] rounded-tr-none bg-lp-chat px-4 py-3">
      <strong className="block">Struk Kopi Senja</strong>
      2 Kopi Susu Gula Aren, 2 Es Teh Manis, 1 Nasi Goreng Spesial
      <span className="block">Total <strong>Rp 81.030</strong>, lunas</span>
      Terima kasih sudah mampir!
    </div>
  );
}

const EVENTS = [
  {
    time: "07.00",
    title: "Buka shift, hitung isi laci",
    desc: "Kasir memasukkan uang per pecahan dan totalnya dijumlahkan sendiri. Waktu tutup nanti, ada angka awal yang jelas.",
    proof: (
      <Lines
        rows={[
          { label: "100.000 x 2", value: "200.000" },
          { label: "50.000 x 1", value: "50.000" },
          { label: "10.000 x 5", value: "50.000" },
          { label: "Modal awal", value: "Rp 300.000", total: true },
        ]}
      />
    ),
  },
  {
    time: "12.40",
    title: "Lunas, struknya masuk WhatsApp",
    desc: "Total dan PPN dihitung di kasir. Isi nomor HP pelanggan, struk terkirim begitu pembayaran lunas.",
    proof: <WhatsAppReceipt />,
  },
  {
    time: "14.10",
    title: "Internet mati, antrean tetap jalan",
    desc: "Transaksi tunai dan QRIS toko disimpan dulu di perangkat, lalu terkirim sendiri saat sinyal kembali.",
    proof: (
      <Lines
        rows={[
          { label: "14.12, tunai", value: "Menunggu", tone: "font-semibold text-lp-alert-dark" },
          { label: "14.15, QRIS toko", value: "Menunggu", tone: "font-semibold text-lp-alert-dark" },
          { label: "14.31, internet kembali", value: "2 terkirim", tone: "font-semibold text-lp-paid" },
        ]}
      />
    ),
  },
  {
    time: "16.00",
    title: "Matcha tinggal tiga",
    desc: "Setiap transaksi mengurangi stok. Yang menipis ketahuan sebelum ada pelanggan yang terlanjur pesan.",
    proof: (
      <Lines
        rows={[
          { label: "Es Teh Manis", value: "80" },
          { label: "Kopi Susu Gula Aren", value: "42" },
          { label: "Matcha Latte", value: "Sisa 3", tone: "font-semibold text-lp-alert-dark" },
        ]}
      />
    ),
  },
  {
    time: "21.30",
    title: "Tutup shift, isi laci cocok",
    desc: "Uang fisik dibandingkan dengan catatan, termasuk kas kecil yang keluar siang tadi. Kurang seribu pun kelihatan.",
    proof: (
      <Lines
        rows={[
          { label: "Modal awal", value: "300.000" },
          { label: "Penjualan tunai", value: "980.000" },
          { label: "Kas kecil, beli es batu", value: "-40.000" },
          { label: "Uang di laci", value: "1.240.000" },
          { label: "Selisih", value: "Rp 0", total: true },
        ]}
      />
    ),
  },
];

function WeekChart() {
  return (
    <figure>
      <div
        role="img"
        aria-label={`Jumlah order per hari: ${ORDERS.map(([d, n]) => `${d} ${n}`).join(", ")}`}
        className="flex items-end gap-1.5 text-center sm:gap-3"
      >
        {ORDERS.map(([day, orders]) => (
          <div key={day} className={`flex-1 ${orders === 100 ? "font-bold" : "text-lp-body"}`}>
            {orders}
            <div className={`mb-2 mt-1 ${orders === 100 ? "bg-lp-sun" : "bg-lp-leaf"}`} style={{ height: orders * 2 }} />
            {day}
          </div>
        ))}
      </div>
      <figcaption className="mt-3 text-[15px] text-lp-body">Jumlah order tujuh hari terakhir</figcaption>
    </figure>
  );
}

// Kolom jam + garis merah buku kas, dipakai semua baris
const timeCell = "border-r border-lp-alert/50 pr-2 pt-7 font-lp text-lg font-bold tabular-nums lg:pt-9 lg:text-[26px]";
const rowGrid = "grid grid-cols-[62px_1fr] border-t border-lp-line lg:grid-cols-[130px_1fr]";
const cellPad = "min-w-0 py-7 pl-4 lg:py-9 lg:pl-10";

export default function DaySection() {
  return (
    <section id="fitur" className="scroll-mt-20 bg-lp-paper">
      <div className={`${container} pb-16 pt-14 lg:pb-28 lg:pt-24`}>
        <h2 className={`${headingClass} lg:max-w-[11em]`}>Satu hari di Kopi Senja</h2>
        <p className="mt-4 max-w-[32em] text-lg text-lp-body">
          Tokonya contoh. Urusannya mungkin kamu kenal: laci, stok, sinyal, dan rekap malam.
        </p>

        <ol className="mt-10 lg:mt-16">
          {EVENTS.map((e) => (
            <li key={e.time} className={rowGrid}>
              <time className={timeCell}>{e.time}</time>
              <div className={`${cellPad} grid gap-x-16 gap-y-5 lg:grid-cols-2`}>
                <div>
                  <h3 className="font-lp text-[25px] font-bold leading-tight lg:text-[32px]">{e.title}</h3>
                  <p className="mt-2.5 max-w-[32em] text-lp-body">{e.desc}</p>
                </div>
                {e.proof}
              </div>
            </li>
          ))}
          <li className={`${rowGrid} border-b border-b-lp-line`}>
            <time className={timeCell}>21.31</time>
            <div className={cellPad}>
              <h3 className="font-lp text-[40px] font-extrabold leading-none tracking-[-0.025em] lg:text-[72px]">
                Laporannya sudah jadi
              </h3>
              <div className="mt-6 grid gap-x-16 gap-y-10 lg:mt-9 lg:grid-cols-2">
                <div>
                  <p className="mb-5 max-w-[32em] text-lp-body">
                    Tidak ada rekap malam. Laba dan margin dihitung dari transaksi hari itu, asal harga
                    modal produk sudah diisi. Dengan Pro, laporan bisa diunduh sebagai PDF atau Excel.
                  </p>
                  <Lines
                    className="text-lg"
                    rows={[
                      { label: "Penjualan", value: "2.480.000" },
                      { label: "Modal barang", value: "1.364.000" },
                      { label: "Laba kotor", value: "Rp 1.116.000", total: true },
                      { label: "Margin", value: "45%" },
                    ]}
                  />
                </div>
                <WeekChart />
              </div>
            </div>
          </li>
        </ol>
      </div>
    </section>
  );
}
