// ProblemSection, masalah kelola toko manual (#masalah)

const PROBLEMS = [
  ["Catat penjualan manual", "Tulis di buku atau Excel satu per satu. Salah hitung, lupa catat, dan rawan selisih kas."],
  ["Stok sering meleset", "Baru sadar barang habis saat pelanggan sudah di depan kasir. Reorder telat, omzet hilang."],
  ["Laporan bikin pusing", "Tutup buku tiap malam, rekap manual berjam-jam, dan tetap tidak yakin angkanya benar."],
];

export default function ProblemSection() {
  return (
    <section className="prob" id="masalah">
      <div className="w">
        <div>
          <h2>Kelola toko manual itu melelahkan.</h2>
          <p className="lead">Bukan jualannya yang susah, tapi mengurus di belakangnya.</p>
        </div>
        <ul>
          {PROBLEMS.map(([t, d]) => <li key={t}><h3>{t}</h3><p>{d}</p></li>)}
        </ul>
      </div>
    </section>
  );
}
