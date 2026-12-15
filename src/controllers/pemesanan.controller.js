// ============================================================================
// CRUD PEMESANAN (INDUK) + DETAIL PENUMPANG (DETAIL) — (ORANG 3)
// File: src/controllers/pemesanan.controller.js
// Tugas utama file ini:
//   1. Menampilkan daftar pemesanan dengan fitur lengkap: Search, Filter, Sort, & Pagination (GET /api/pemesanan)
//   2. Menampilkan detail 1 pemesanan beserta daftar penumpang & riwayat log (GET /api/pemesanan/:id)
//   3. Menyimpan pemesanan baru + array DetailPenumpang + log awal secara atomik (POST /api/pemesanan)
//   4. Mengedit pemesanan & daftar penumpangnya — khusus status DIAJUKAN (PUT /api/pemesanan/:id)
//   5. Menghapus pemesanan — khusus status DIAJUKAN, otomatis cascade ke anak (DELETE /api/pemesanan/:id)
// Catatan: Perubahan status (setujui/tolak/selesai) dipisah ke src/controllers/transaksi.controller.js
// ============================================================================

const prisma = require('../lib/prisma');
const { HttpError, asyncHandler } = require('../lib/httpError');

// Batas waktu tunggu & eksekusi transaksi Prisma ke database cloud Neon
const TX_OPTIONS = { maxWait: 10000, timeout: 20000 };

// Whitelist (daftar putih) nilai status & kolom pengurutan yang sah untuk mencegah query liar / error Prisma
const STATUS_VALID = ['DIAJUKAN', 'DISETUJUI', 'DITOLAK', 'SELESAI'];
const SORT_VALID = ['createdAt', 'namaPemesan', 'jumlahKursi', 'status', 'id'];

// Konfigurasi select ringkas untuk halaman daftar (tabel utama) agar payload JSON ringan & cepat
const RINGKAS_BUGGY = { select: { id: true, kodeUnit: true, namaBuggy: true, kapasitasMaks: true, slotTersedia: true, statusAktif: true } };
const RINGKAS_HALTE = { select: { id: true, kodeHalte: true, namaHalte: true, zona: true } };

// Konfigurasi include lengkap khusus untuk halaman Detail Pemesanan & response setelah POST/PUT
const INCLUDE_DETAIL = {
  buggy: true,
  halteAsal: true,
  halteTujuan: true,
  detailPenumpang: { orderBy: { id: 'asc' } }, // Daftar penumpang urut sesuai urutan saat diinput
  logs: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }, // Timeline log urut kronologis dari awal (AJUKAN) sampai akhir
};

// ---------- HELPER VALIDASI ----------

// Ubah ID dari URL menjadi angka bulat positif, lempar 400 jika huruf/negatif/nol
function parseId(raw, label = 'ID pemesanan') {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, `${label} harus berupa angka bulat positif`);
  return id;
}

// Helper pengecek string kosong & pengecek ID positif valid
const teksKosong = (v) => typeof v !== 'string' || v.trim() === '';
const idValid = (v) => Number.isInteger(Number(v)) && Number(v) > 0 && v !== null && v !== '';

// Validasi format body JSON untuk POST (buat) dan PUT (ubah).
// Mengumpulkan seluruh kesalahan input ke array `errors` lalu melempar 400 jika ada yang gagal.
function validasiBody(body = {}) {
  const errors = [];

  // 1. Validasi kolom induk pemesanan
  if (teksKosong(body.namaPemesan)) errors.push({ field: 'namaPemesan', message: 'Nama pemesan wajib diisi' });
  if (!idValid(body.buggyId)) errors.push({ field: 'buggyId', message: 'Unit Buggy wajib dipilih' });
  if (!idValid(body.halteAsalId)) errors.push({ field: 'halteAsalId', message: 'Halte asal wajib dipilih' });
  if (!idValid(body.halteTujuanId)) errors.push({ field: 'halteTujuanId', message: 'Halte tujuan wajib dipilih' });

  // Aturan logika dasar: penumpang tidak boleh naik dan turun di halte yang sama persis!
  if (idValid(body.halteAsalId) && idValid(body.halteTujuanId) && Number(body.halteAsalId) === Number(body.halteTujuanId)) {
    errors.push({ field: 'halteTujuanId', message: 'Halte tujuan tidak boleh sama dengan halte asal' });
  }

  // Catatan bersifat opsional (nullable), tapi jika dikirim harus berupa string
  if (body.catatan !== undefined && body.catatan !== null && typeof body.catatan !== 'string') {
    errors.push({ field: 'catatan', message: 'Catatan harus berupa teks' });
  }

  // 2. Validasi array anak `detailPenumpang` (Relasi Induk-Detail: minimal wajib ada 1 penumpang)
  const penumpang = [];
  if (!Array.isArray(body.detailPenumpang) || body.detailPenumpang.length === 0) {
    errors.push({ field: 'detailPenumpang', message: 'Minimal 1 penumpang harus diisi' });
  } else {
    // Cek tiap baris penumpang satu per satu (nama wajib ada, NRP wajib berupa angka 5 s/d 20 digit)
    body.detailPenumpang.forEach((p, i) => {
      if (teksKosong(p?.namaPenumpang)) errors.push({ field: `detailPenumpang[${i}].namaPenumpang`, message: `Nama penumpang ke-${i + 1} wajib diisi` });
      if (teksKosong(p?.nrp)) errors.push({ field: `detailPenumpang[${i}].nrp`, message: `NRP penumpang ke-${i + 1} wajib diisi` });
      else if (!/^[0-9]{5,20}$/.test(p.nrp.trim())) {
        errors.push({ field: `detailPenumpang[${i}].nrp`, message: `NRP penumpang ke-${i + 1} harus berupa angka (5-20 digit)` });
      }
      penumpang.push({ namaPenumpang: String(p?.namaPenumpang ?? '').trim(), nrp: String(p?.nrp ?? '').trim() });
    });
  }

  if (errors.length > 0) throw new HttpError(400, 'Validasi gagal', errors);

  // Kembalikan data yang sudah dibersihkan & dikonversi ke tipe data yang benar
  return {
    namaPemesan: body.namaPemesan.trim(),
    buggyId: Number(body.buggyId),
    halteAsalId: Number(body.halteAsalId),
    halteTujuanId: Number(body.halteTujuanId),
    catatan: body.catatan ? body.catatan.trim() : null,
    penumpang,
  };
}

// Validasi ke database (Referential & Business Rules):
// Memastikan buggy ada & aktif, kedua halte ada, kedua halte memang dilalui rute buggy tersebut,
// dan jumlah kursi yang dipesan tidak melebihi kapasitas fisik maksimal buggy.
async function cekReferensi(client, data) {
  // 1. Cek keberadaan unit buggy & pastikan statusnya sedang aktif beroperasi
  const buggy = await client.buggy.findUnique({ where: { id: data.buggyId } });
  if (!buggy) throw new HttpError(400, 'Unit Buggy tidak ditemukan', [{ field: 'buggyId', message: 'Unit Buggy tidak ditemukan' }]);

  if (!buggy.statusAktif) {
    throw new HttpError(400, `Unit Buggy ${buggy.kodeUnit} sedang tidak aktif`, [{ field: 'buggyId', message: 'Unit Buggy sedang tidak aktif' }]);
  }

  // 2. Cek apakah ID halte asal dan ID halte tujuan benar-benar ada di tabel Halte
  const halte = await client.halte.findMany({ where: { id: { in: [data.halteAsalId, data.halteTujuanId] } }, select: { id: true } });
  const ada = new Set(halte.map((h) => h.id));
  const errors = [];
  if (!ada.has(data.halteAsalId)) errors.push({ field: 'halteAsalId', message: 'Halte asal tidak ditemukan' });
  if (!ada.has(data.halteTujuanId)) errors.push({ field: 'halteTujuanId', message: 'Halte tujuan tidak ditemukan' });
  if (errors.length) throw new HttpError(400, 'Validasi gagal', errors);

  // 3. Validasi Rute Many-to-Many: pastikan halte asal & tujuan memang berada pada jalur resmi RuteBuggy milik unit tersebut!
  //    (Supaya tidak bisa memesan Buggy Merah untuk naik/turun di halte yang tidak pernah dilewati Buggy Merah)
  const ruteBuggy = await client.ruteBuggy.findMany({
    where: { buggyId: data.buggyId },
    select: { halteId: true },
  });
  const halteDiRute = new Set(ruteBuggy.map((r) => r.halteId));
  if (halteDiRute.size > 0) {
    const ruteErrors = [];
    if (!halteDiRute.has(data.halteAsalId)) {
      ruteErrors.push({ field: 'halteAsalId', message: `Halte asal tidak berada pada jalur ${buggy.namaBuggy}` });
    }
    if (!halteDiRute.has(data.halteTujuanId)) {
      ruteErrors.push({ field: 'halteTujuanId', message: `Halte tujuan tidak berada pada jalur ${buggy.namaBuggy}` });
    }
    if (ruteErrors.length) {
      throw new HttpError(
        400,
        `Halte naik dan turun harus berada pada jalur resmi ${buggy.namaBuggy} (${buggy.kodeUnit})`,
        ruteErrors
      );
    }
  }

  // 4. Pastikan jumlah penumpang dalam 1 rombongan tidak melebihi total kursi fisik mobil (`kapasitasMaks`)
  if (data.penumpang.length > buggy.kapasitasMaks) {
    throw new HttpError(400, `Jumlah penumpang (${data.penumpang.length}) melebihi kapasitas maksimum Buggy ${buggy.kodeUnit} (${buggy.kapasitasMaks} kursi)`, [
      { field: 'detailPenumpang', message: `Maksimal ${buggy.kapasitasMaks} penumpang untuk unit ini` },
    ]);
  }
  return buggy;
}

// ---------- HANDLER ENDPOINT ----------

// ----------------------------------------------------------------------------
// 1. GET /api/pemesanan?search=&status=&buggyId=&nrp=&sort=&order=&page=&limit=
//    Menampilkan daftar pemesanan dengan Search, Filter, Sort, dan Pagination
// ----------------------------------------------------------------------------
const daftar = asyncHandler(async (req, res) => {
  const { search, status, buggyId, nrp, order } = req.query;
  const sort = req.query.sort || req.query.sortBy; // Mendukung parameter ?sort= maupun ?sortBy=
  const errors = [];

  // Validasi parameter pagination (default: halaman 1, 10 data per halaman, maksimal 100 per halaman)
  const page = req.query.page === undefined ? 1 : Number(req.query.page);
  const limit = req.query.limit === undefined ? 10 : Number(req.query.limit);
  if (!Number.isInteger(page) || page < 1) errors.push({ field: 'page', message: 'page harus angka bulat >= 1' });
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) errors.push({ field: 'limit', message: 'limit harus angka bulat 1-100' });

  // Validasi filter status (harus salah satu dari 4 enum StatusPemesanan) & filter buggyId
  const statusFilter = status ? String(status).toUpperCase() : '';
  if (statusFilter && !STATUS_VALID.includes(statusFilter)) {
    errors.push({ field: 'status', message: `status harus salah satu dari: ${STATUS_VALID.join(', ')}` });
  }
  if (buggyId && !idValid(buggyId)) errors.push({ field: 'buggyId', message: 'buggyId harus angka bulat positif' });

  // Validasi kolom pengurutan (default: terbaru / createdAt desc)
  const sortField = sort || 'createdAt';
  if (!SORT_VALID.includes(sortField)) errors.push({ field: 'sort', message: `sort harus salah satu dari: ${SORT_VALID.join(', ')}` });
  const sortOrder = order ? String(order).toLowerCase() : 'desc';
  if (!['asc', 'desc'].includes(sortOrder)) errors.push({ field: 'order', message: 'order harus asc atau desc' });

  if (errors.length) throw new HttpError(400, 'Parameter query tidak valid', errors);

  // Susun objek kondisi `where` Prisma secara dinamis berdasarkan filter yang aktif
  const where = {};
  if (statusFilter) where.status = statusFilter;
  if (buggyId) where.buggyId = Number(buggyId);

  // Filter khusus NRP: cari pemesanan yang di tabel anaknya (`detailPenumpang`) minimal ada 1 penumpang ber-NRP tersebut
  const nrpFilter = typeof nrp === 'string' ? nrp.trim() : '';
  if (nrpFilter) {
    where.detailPenumpang = { some: { nrp: nrpFilter } };
  }

  // Pencarian kata kunci (`search`): cocokkan secara case-insensitive (`mode: 'insensitive'`)
  // ke `namaPemesan` di tabel induk ATAU `namaPenumpang` / `nrp` di tabel anak `DetailPenumpang`
  const kataKunci = typeof search === 'string' ? search.trim() : '';
  if (kataKunci) {
    const cocok = { contains: kataKunci, mode: 'insensitive' };
    where.OR = [
      { namaPemesan: cocok },
      { detailPenumpang: { some: { OR: [{ namaPenumpang: cocok }, { nrp: cocok }] } } },
    ];
  }

  // Tambahkan `id: 'desc'` sebagai pengurut kedua (tie-breaker) supaya jika ada 2 baris dengan nilai sort sama
  // (misalnya jumlahKursi sama-sama 2), urutan baris tidak loncat-loncat saat pindah halaman pagination
  const orderBy = sortField === 'id' ? [{ id: sortOrder }] : [{ [sortField]: sortOrder }, { id: 'desc' }];

  // Jalankan `count` (total baris keseluruhan) dan `findMany` (potongan baris halaman ini) dalam 1 transaksi
  // agar angka `total` dan isi `data` selalu konsisten pada waktu pembacaan yang sama
  const [total, data] = await prisma.$transaction([
    prisma.pemesanan.count({ where }),
    prisma.pemesanan.findMany({
      where,
      orderBy,
      skip: (page - 1) * limit, // Rumus OFFSET SQL: lewati data halaman-halaman sebelumnya
      take: limit,              // Rumus LIMIT SQL: ambil sebanyak `limit` baris
      include: { buggy: RINGKAS_BUGGY, halteAsal: RINGKAS_HALTE, halteTujuan: RINGKAS_HALTE },
    }),
  ]);

  // Kirim data beserta metadata pagination (`page`, `limit`, `total`, `totalPages`) untuk komponen halaman di Frontend
  res.json({ data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } });
});

// ----------------------------------------------------------------------------
// 2. GET /api/pemesanan/:id -> Ambil detail lengkap 1 pemesanan + penumpang + log
// ----------------------------------------------------------------------------
const detail = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const data = await prisma.pemesanan.findUnique({ where: { id }, include: INCLUDE_DETAIL });
  if (!data) throw new HttpError(404, `Pemesanan dengan id ${id} tidak ditemukan`);
  res.json({ data });
});

// ----------------------------------------------------------------------------
// 3. POST /api/pemesanan -> Simpan Induk Pemesanan + array DetailPenumpang + Log awal
// ----------------------------------------------------------------------------
const buat = asyncHandler(async (req, res) => {
  const d = validasiBody(req.body);           // 1. Validasi format input body & daftar penumpang
  const buggy = await cekReferensi(prisma, d); // 2. Validasi buggy aktif, halte ada di jalur rute, & kapasitas cukup

  // 3. Nested Create Prisma: menyimpan ke 3 tabel sekaligus (Pemesanan, DetailPenumpang, LogTransaksi)
  //    dalam 1 transaksi database otomatis. Jika salah satu gagal, semuanya batal (tidak ada data yatim/setengah jadi).
  //    Catatan: saat baru `DIAJUKAN`, slot kursi buggy BELUM dikurangi (`perubahanSlot: 0`),
  //    karena kursi baru dikurangi setelah diverifikasi & disetujui operator (`PATCH /setujui`).
  const data = await prisma.pemesanan.create({
    data: {
      namaPemesan: d.namaPemesan,
      buggyId: d.buggyId,
      halteAsalId: d.halteAsalId,
      halteTujuanId: d.halteTujuanId,
      // PENTING: jumlahKursi dihitung otomatis oleh backend dari `d.penumpang.length`
      // (bukan diambil dari input angka client) agar jumlah kursi & jumlah baris penumpang dijamin 100% sinkron!
      jumlahKursi: d.penumpang.length,
      catatan: d.catatan,
      status: 'DIAJUKAN',
      detailPenumpang: { create: d.penumpang },
      logs: { create: { aksi: 'AJUKAN', perubahanSlot: 0, sisaSlotAkhir: buggy.slotTersedia, keterangan: 'Pemesanan diajukan' } },
    },
    include: INCLUDE_DETAIL,
  });

  // Balas HTTP 201 Created
  res.status(201).json({ message: 'Pemesanan berhasil diajukan', data });
});

// ----------------------------------------------------------------------------
// 4. PUT /api/pemesanan/:id -> Edit pemesanan (HANYA boleh saat status masih DIAJUKAN)
// ----------------------------------------------------------------------------
const ubah = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const d = validasiBody(req.body);

  // Cek apakah pemesanan ada, dan pastikan statusnya masih DIAJUKAN
  const ada = await prisma.pemesanan.findUnique({ where: { id }, select: { status: true } });
  if (!ada) throw new HttpError(404, `Pemesanan dengan id ${id} tidak ditemukan`);
  if (ada.status !== 'DIAJUKAN') {
    // Jika sudah DISETUJUI / DITOLAK / SELESAI, tolak dengan 409 Conflict karena slot/keputusan sudah berjalan
    throw new HttpError(409, `Pemesanan berstatus ${ada.status} tidak dapat diubah. Hanya pemesanan DIAJUKAN yang boleh diedit.`);
  }
  await cekReferensi(prisma, d);

  // Jalankan update induk + penggantian daftar penumpang di dalam transaksi atomik ($transaction)
  const data = await prisma.$transaction(async (tx) => {
    // Anti Race-Condition: sertakan `status: 'DIAJUKAN'` langsung di klausa `where` pada `updateMany`.
    // Kalau di sepersekian detik yang sama operator kebetulan baru saja menyetujui/menolak pesanan ini,
    // maka `hasil.count` bernilai 0 -> batalkan edit dan lempar 409 Conflict!
    const hasil = await tx.pemesanan.updateMany({
      where: { id, status: 'DIAJUKAN' },
      data: {
        namaPemesan: d.namaPemesan,
        buggyId: d.buggyId,
        halteAsalId: d.halteAsalId,
        halteTujuanId: d.halteTujuanId,
        jumlahKursi: d.penumpang.length,
        catatan: d.catatan,
      },
    });
    if (hasil.count === 0) throw new HttpError(409, 'Status pemesanan sudah berubah, data tidak dapat diubah. Muat ulang halaman.');

    // Ganti seluruh daftar penumpang lama dengan daftar penumpang baru dari form (hapus lama -> buat baru)
    await tx.detailPenumpang.deleteMany({ where: { pemesananId: id } });
    await tx.detailPenumpang.createMany({ data: d.penumpang.map((p) => ({ ...p, pemesananId: id })) });

    return tx.pemesanan.findUnique({ where: { id }, include: INCLUDE_DETAIL });
  }, TX_OPTIONS);

  res.json({ message: 'Pemesanan berhasil diperbarui', data });
});

// ----------------------------------------------------------------------------
// 5. DELETE /api/pemesanan/:id -> Hapus pemesanan (HANYA boleh saat status masih DIAJUKAN)
// ----------------------------------------------------------------------------
const hapus = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);

  // Cek keberadaan data & pastikan statusnya masih DIAJUKAN
  const ada = await prisma.pemesanan.findUnique({ where: { id }, select: { status: true } });
  if (!ada) throw new HttpError(404, `Pemesanan dengan id ${id} tidak ditemukan`);
  if (ada.status !== 'DIAJUKAN') {
    throw new HttpError(409, `Pemesanan berstatus ${ada.status} tidak dapat dihapus. Hanya pemesanan DIAJUKAN yang boleh dihapus.`);
  }

  // Gunakan deleteMany dengan syarat `status: 'DIAJUKAN'` untuk mencegah race condition jika baru saja diproses operator.
  // Catatan: seluruh baris `DetailPenumpang` dan `LogTransaksi` milik pesanan ini otomatis ikut terhapus
  // oleh PostgreSQL karena aturan `onDelete: Cascade` di schema.prisma.
  const hasil = await prisma.pemesanan.deleteMany({ where: { id, status: 'DIAJUKAN' } });
  if (hasil.count === 0) throw new HttpError(409, 'Status pemesanan sudah berubah, data tidak dapat dihapus. Muat ulang halaman.');

  res.json({ message: 'Pemesanan berhasil dihapus' });
});

module.exports = { daftar, detail, buat, ubah, hapus };
