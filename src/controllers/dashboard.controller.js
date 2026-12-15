// ============================================================================
// BAGIAN 3 / 3 (ORANG 4): Endpoint Agregasi Dashboard Monitoring
// File: src/controllers/dashboard.controller.js
// Tugas utama file ini:
//   Menyediakan 1 endpoint ringkasan cepat (GET /api/dashboard/summary) untuk halaman Dashboard:
//   1. Menghitung total pemesanan & rincian jumlah per status (DIAJUKAN, DISETUJUI, DITOLAK, SELESAI)
//      menggunakan `prisma.pemesanan.groupBy` di level database (SELURUH DATA lintas halaman pagination!)
//   2. Mengambil status kursi (`slotTersedia` / `kapasitasMaks`) dan rute seluruh armada buggy
//   3. Mengambil 5 aktivitas terbaru dari tabel `LogTransaksi` (recent activity feed)
//   4. Mendukung filter opsional `?buggyId=` (mode tampilan sopir unit tertentu) dan `?nrp=` (mode tampilan mahasiswa tertentu)
// ============================================================================

// Import instance tunggal PrismaClient
const prisma = require('../lib/prisma');
// Import HttpError & asyncHandler
const { HttpError, asyncHandler } = require('../lib/httpError');

// Daftar tetap 4 status resmi dari enum StatusPemesanan di schema.prisma.
// Dipakai untuk memastikan response `perStatus` SELALU memiliki keempat key meskipun salah satu status jumlahnya 0 di database.
const DAFTAR_STATUS = ['DIAJUKAN', 'DISETUJUI', 'DITOLAK', 'SELESAI'];

// Helper memvalidasi query opsional ?buggyId=
// - Jika tidak dikirim (undefined) atau string kosong (""), kembalikan null (artinya tampilkan semua buggy)
// - Jika dikirim, wajib berupa angka bulat positif; kalau tidak valid -> lempar 400 Bad Request
function parseBuggyId(raw) {
  if (raw === undefined || raw === '') return null;
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(400, 'Parameter buggyId harus berupa angka bulat positif');
  }
  return id;
}

// ----------------------------------------------------------------------------
// GET /api/dashboard/summary?buggyId=&nrp=
// ----------------------------------------------------------------------------
const summary = asyncHandler(async (req, res) => {
  // 1. Baca & bersihkan parameter query filter (keduanya bersifat opsional)
  const buggyId = parseBuggyId(req.query.buggyId);
  const nrpFilter = typeof req.query.nrp === 'string' ? req.query.nrp.trim() : '';

  // 2. Susun objek kondisi filter `wherePemesanan` secara dinamis:
  const wherePemesanan = {};
  // Jika ada ?buggyId=1 -> hitung hanya pemesanan pada unit buggy ID 1
  if (buggyId) wherePemesanan.buggyId = buggyId;
  // Jika ada ?nrp=502724... -> filter relasi One-to-Many ke tabel anak DetailPenumpang:
  // `some` artinya: ambil pemesanan yang di dalam daftar penumpangnya minimal ada 1 orang dengan NRP tersebut
  if (nrpFilter) wherePemesanan.detailPenumpang = { some: { nrp: nrpFilter } };

  // Filter untuk daftar kartu armada buggy: jika ada ?buggyId maka tampilkan buggy itu saja, jika tidak tampilkan semua ({})
  const whereBuggy = buggyId ? { id: buggyId } : {};

  // Filter untuk 5 log aktivitas terbaru (LogTransaksi):
  // Jika sedang difilter berdasarkan buggyId atau nrp, log yang muncul juga ikut disaring hanya milik pemesanan yang cocok!
  const whereLog = {};
  if (buggyId || nrpFilter) {
    // Filter relasi dari LogTransaksi -> Pemesanan memakai kondisi wherePemesanan yang sama persis
    whereLog.pemesanan = wherePemesanan;
  }

  // 3. Jalankan 3 query sekaligus dalam 1 batch `prisma.$transaction([...])`:
  //    Keuntungannya: ketiga angka/daftar diambil pada snapshot waktu database yang konsisten (tidak belang-belang)
  const [grouped, buggies, recentLogs] = await prisma.$transaction([
    // QUERY A: Agregasi SQL `SELECT status, COUNT(*) FROM "Pemesanan" WHERE ... GROUP BY status`
    // Kenapa wajib pakai groupBy di backend, bukan menghitung array di Frontend?
    // Karena endpoint daftar pemesanan memakai pagination (misal cuma ambil 10 baris di page 1).
    // Kalau dihitung di Frontend, angkanya cuma menghitung 10 data halaman 1!
    // Dengan groupBy di database, rekap selalu 100% akurat menghitung SELURUH data lintas semua halaman pagination.
    prisma.pemesanan.groupBy({
      by: ['status'],
      where: wherePemesanan,
      _count: { _all: true },
    }),

    // QUERY B: Ambil status kapasitas & sisa slot tiap armada buggy beserta urutan halte yang dilaluinya
    prisma.buggy.findMany({
      where: whereBuggy,
      orderBy: { kodeUnit: 'asc' }, // Urut B-01, B-02, dst.
      select: {
        id: true,
        kodeUnit: true,
        namaBuggy: true,
        kapasitasMaks: true,
        slotTersedia: true,
        statusAktif: true,
        ruteHalte: {
          orderBy: { urutanPemberhentian: 'asc' },
          select: {
            urutanPemberhentian: true,
            halte: {
              select: { id: true, kodeHalte: true, namaHalte: true },
            },
          },
        },
      },
    }),

    // QUERY C: Ambil 5 riwayat perubahan terakhir dari tabel LogTransaksi untuk timeline aktivitas Dashboard
    prisma.logTransaksi.findMany({
      where: whereLog,
      take: 5, // Batasi hanya 5 log paling baru agar ringan
      // Urutkan dari waktu terbaru (createdAt desc); jika ada 2 log di detik yang sama, tie-breaker pakai id desc
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: {
        // Sertakan ringkasan pemesanan & kode unit buggy agar UI Dashboard bisa menampilkan konteks log-nya
        pemesanan: {
          select: {
            id: true,
            namaPemesan: true,
            status: true,
            buggy: { select: { kodeUnit: true, namaBuggy: true } },
          },
        },
      },
    }),
  ]);

  // 4. Olah hasil `grouped` menjadi objek `perStatus` yang rapi dan hitung `totalPemesanan`:
  //    Catatan penting SQL GROUP BY: jika di database belum ada satu pun pesanan berstatus `DITOLAK`,
  //    maka hasil `grouped` dari PostgreSQL TIDAK mengembalikan baris `DITOLAK` sama sekali!
  //    Oleh karena itu kita inisialisasi dulu semua 4 status dengan angka 0 memakai `Object.fromEntries`:
  //    `{ DIAJUKAN: 0, DISETUJUI: 0, DITOLAK: 0, SELESAI: 0 }` supaya Frontend tidak pernah mengalami `undefined`.
  const perStatus = Object.fromEntries(DAFTAR_STATUS.map((s) => [s, 0]));
  let totalPemesanan = 0;

  // Isi nilai sebenarnya dari hasil query groupBy sekaligus menjumlahkan total seluruh pemesanan
  for (const row of grouped) {
    const jumlah = row._count._all;
    perStatus[row.status] = jumlah;
    totalPemesanan += jumlah;
  }

  // 5. Kirim response JSON lengkap beserta timestamp `updatedAt` (dipakai indikator "Terakhir diperbarui" pada auto-refresh Dashboard)
  res.json({
    data: {
      totalPemesanan,
      perStatus,
      buggies,
      recentLogs,
      updatedAt: new Date().toISOString(),
    },
  });
});

// Ekspor handler summary untuk dipasang di src/routes/dashboard.routes.js (GET /api/dashboard/summary)
module.exports = { summary };
