// CRUD Pemesanan (induk) + DetailPenumpang (detail).
// Perubahan status (setujui/tolak/selesai) ada di transaksi.controller.js.
const prisma = require('../lib/prisma');
const { HttpError, asyncHandler } = require('../lib/httpError');

const TX_OPTIONS = { maxWait: 10000, timeout: 20000 };
const STATUS_VALID = ['DIAJUKAN', 'DISETUJUI', 'DITOLAK', 'SELESAI'];
const SORT_VALID = ['createdAt', 'namaPemesan', 'jumlahKursi', 'status', 'id'];

const RINGKAS_BUGGY = { select: { id: true, kodeUnit: true, namaBuggy: true, kapasitasMaks: true, slotTersedia: true, statusAktif: true } };
const RINGKAS_HALTE = { select: { id: true, kodeHalte: true, namaHalte: true, zona: true } };

const INCLUDE_DETAIL = {
  buggy: true,
  halteAsal: true,
  halteTujuan: true,
  detailPenumpang: { orderBy: { id: 'asc' } },
  logs: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
};

// ---------- helper validasi ----------

function parseId(raw, label = 'ID pemesanan') {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, `${label} harus berupa angka bulat positif`);
  return id;
}

const teksKosong = (v) => typeof v !== 'string' || v.trim() === '';
const idValid = (v) => Number.isInteger(Number(v)) && Number(v) > 0 && v !== null && v !== '';

// Validasi body untuk POST dan PUT. Mengembalikan data bersih, atau melempar 400 berisi daftar error.
function validasiBody(body = {}) {
  const errors = [];

  if (teksKosong(body.namaPemesan)) errors.push({ field: 'namaPemesan', message: 'Nama pemesan wajib diisi' });
  if (!idValid(body.buggyId)) errors.push({ field: 'buggyId', message: 'Unit Buggy wajib dipilih' });
  if (!idValid(body.halteAsalId)) errors.push({ field: 'halteAsalId', message: 'Halte asal wajib dipilih' });
  if (!idValid(body.halteTujuanId)) errors.push({ field: 'halteTujuanId', message: 'Halte tujuan wajib dipilih' });
  if (idValid(body.halteAsalId) && idValid(body.halteTujuanId) && Number(body.halteAsalId) === Number(body.halteTujuanId)) {
    errors.push({ field: 'halteTujuanId', message: 'Halte tujuan tidak boleh sama dengan halte asal' });
  }

  if (body.catatan !== undefined && body.catatan !== null && typeof body.catatan !== 'string') {
    errors.push({ field: 'catatan', message: 'Catatan harus berupa teks' });
  }

  const penumpang = [];
  if (!Array.isArray(body.detailPenumpang) || body.detailPenumpang.length === 0) {
    errors.push({ field: 'detailPenumpang', message: 'Minimal 1 penumpang harus diisi' });
  } else {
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

  return {
    namaPemesan: body.namaPemesan.trim(),
    buggyId: Number(body.buggyId),
    halteAsalId: Number(body.halteAsalId),
    halteTujuanId: Number(body.halteTujuanId),
    catatan: body.catatan ? body.catatan.trim() : null,
    penumpang,
  };
}

// Pastikan buggy & kedua halte ada, dan jumlah penumpang tidak melebihi kapasitas maksimum.
async function cekReferensi(client, data) {
  const buggy = await client.buggy.findUnique({ where: { id: data.buggyId } });
  if (!buggy) throw new HttpError(400, 'Unit Buggy tidak ditemukan', [{ field: 'buggyId', message: 'Unit Buggy tidak ditemukan' }]);

  if (!buggy.statusAktif) {
    throw new HttpError(400, `Unit Buggy ${buggy.kodeUnit} sedang tidak aktif`, [{ field: 'buggyId', message: 'Unit Buggy sedang tidak aktif' }]);
  }

  const halte = await client.halte.findMany({ where: { id: { in: [data.halteAsalId, data.halteTujuanId] } }, select: { id: true } });
  const ada = new Set(halte.map((h) => h.id));
  const errors = [];
  if (!ada.has(data.halteAsalId)) errors.push({ field: 'halteAsalId', message: 'Halte asal tidak ditemukan' });
  if (!ada.has(data.halteTujuanId)) errors.push({ field: 'halteTujuanId', message: 'Halte tujuan tidak ditemukan' });
  if (errors.length) throw new HttpError(400, 'Validasi gagal', errors);

  // Pastikan halte asal & tujuan benar-benar ada di jalur RuteBuggy unit tersebut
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

  if (data.penumpang.length > buggy.kapasitasMaks) {
    throw new HttpError(400, `Jumlah penumpang (${data.penumpang.length}) melebihi kapasitas maksimum Buggy ${buggy.kodeUnit} (${buggy.kapasitasMaks} kursi)`, [
      { field: 'detailPenumpang', message: `Maksimal ${buggy.kapasitasMaks} penumpang untuk unit ini` },
    ]);
  }
  return buggy;
}

// ---------- handler ----------

// GET /api/pemesanan?search=&status=&buggyId=&nrp=&sort=&order=&page=&limit=
const daftar = asyncHandler(async (req, res) => {
  const { search, status, buggyId, nrp, order } = req.query;
  const sort = req.query.sort || req.query.sortBy;
  const errors = [];

  const page = req.query.page === undefined ? 1 : Number(req.query.page);
  const limit = req.query.limit === undefined ? 10 : Number(req.query.limit);
  if (!Number.isInteger(page) || page < 1) errors.push({ field: 'page', message: 'page harus angka bulat >= 1' });
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) errors.push({ field: 'limit', message: 'limit harus angka bulat 1-100' });

  const statusFilter = status ? String(status).toUpperCase() : '';
  if (statusFilter && !STATUS_VALID.includes(statusFilter)) {
    errors.push({ field: 'status', message: `status harus salah satu dari: ${STATUS_VALID.join(', ')}` });
  }
  if (buggyId && !idValid(buggyId)) errors.push({ field: 'buggyId', message: 'buggyId harus angka bulat positif' });

  const sortField = sort || 'createdAt';
  if (!SORT_VALID.includes(sortField)) errors.push({ field: 'sort', message: `sort harus salah satu dari: ${SORT_VALID.join(', ')}` });
  const sortOrder = order ? String(order).toLowerCase() : 'desc';
  if (!['asc', 'desc'].includes(sortOrder)) errors.push({ field: 'order', message: 'order harus asc atau desc' });

  if (errors.length) throw new HttpError(400, 'Parameter query tidak valid', errors);

  const where = {};
  if (statusFilter) where.status = statusFilter;
  if (buggyId) where.buggyId = Number(buggyId);

  const nrpFilter = typeof nrp === 'string' ? nrp.trim() : '';
  if (nrpFilter) {
    where.detailPenumpang = { some: { nrp: nrpFilter } };
  }

  const kataKunci = typeof search === 'string' ? search.trim() : '';
  if (kataKunci) {
    const cocok = { contains: kataKunci, mode: 'insensitive' };
    where.OR = [
      { namaPemesan: cocok },
      { detailPenumpang: { some: { OR: [{ namaPenumpang: cocok }, { nrp: cocok }] } } },
    ];
  }

  // orderBy kedua (id) menjaga urutan tetap stabil antar halaman
  const orderBy = sortField === 'id' ? [{ id: sortOrder }] : [{ [sortField]: sortOrder }, { id: 'desc' }];

  const [total, data] = await prisma.$transaction([
    prisma.pemesanan.count({ where }),
    prisma.pemesanan.findMany({
      where,
      orderBy,
      skip: (page - 1) * limit,
      take: limit,
      include: { buggy: RINGKAS_BUGGY, halteAsal: RINGKAS_HALTE, halteTujuan: RINGKAS_HALTE },
    }),
  ]);

  res.json({ data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } });
});

// GET /api/pemesanan/:id
const detail = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const data = await prisma.pemesanan.findUnique({ where: { id }, include: INCLUDE_DETAIL });
  if (!data) throw new HttpError(404, `Pemesanan dengan id ${id} tidak ditemukan`);
  res.json({ data });
});

// POST /api/pemesanan  -> simpan induk + array detailPenumpang sekaligus
const buat = asyncHandler(async (req, res) => {
  const d = validasiBody(req.body);
  const buggy = await cekReferensi(prisma, d);

  // Nested create: induk, detail, dan log awal tersimpan dalam 1 operasi atomik oleh Prisma
  const data = await prisma.pemesanan.create({
    data: {
      namaPemesan: d.namaPemesan,
      buggyId: d.buggyId,
      halteAsalId: d.halteAsalId,
      halteTujuanId: d.halteTujuanId,
      jumlahKursi: d.penumpang.length, // dihitung dari jumlah penumpang, bukan dari input klien
      catatan: d.catatan,
      status: 'DIAJUKAN',
      detailPenumpang: { create: d.penumpang },
      logs: { create: { aksi: 'AJUKAN', perubahanSlot: 0, sisaSlotAkhir: buggy.slotTersedia, keterangan: 'Pemesanan diajukan' } },
    },
    include: INCLUDE_DETAIL,
  });

  res.status(201).json({ message: 'Pemesanan berhasil diajukan', data });
});

// PUT /api/pemesanan/:id  -> hanya saat status DIAJUKAN; daftar penumpang diganti seluruhnya
const ubah = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const d = validasiBody(req.body);

  const ada = await prisma.pemesanan.findUnique({ where: { id }, select: { status: true } });
  if (!ada) throw new HttpError(404, `Pemesanan dengan id ${id} tidak ditemukan`);
  if (ada.status !== 'DIAJUKAN') {
    throw new HttpError(409, `Pemesanan berstatus ${ada.status} tidak dapat diubah. Hanya pemesanan DIAJUKAN yang boleh diedit.`);
  }
  await cekReferensi(prisma, d);

  const data = await prisma.$transaction(async (tx) => {
    // Syarat status ikut di where: jika sempat disetujui/ditolak oleh orang lain, count = 0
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

    await tx.detailPenumpang.deleteMany({ where: { pemesananId: id } });
    await tx.detailPenumpang.createMany({ data: d.penumpang.map((p) => ({ ...p, pemesananId: id })) });

    return tx.pemesanan.findUnique({ where: { id }, include: INCLUDE_DETAIL });
  }, TX_OPTIONS);

  res.json({ message: 'Pemesanan berhasil diperbarui', data });
});

// DELETE /api/pemesanan/:id  -> hanya saat status DIAJUKAN (detail & log ikut terhapus via onDelete: Cascade)
const hapus = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);

  const ada = await prisma.pemesanan.findUnique({ where: { id }, select: { status: true } });
  if (!ada) throw new HttpError(404, `Pemesanan dengan id ${id} tidak ditemukan`);
  if (ada.status !== 'DIAJUKAN') {
    throw new HttpError(409, `Pemesanan berstatus ${ada.status} tidak dapat dihapus. Hanya pemesanan DIAJUKAN yang boleh dihapus.`);
  }

  const hasil = await prisma.pemesanan.deleteMany({ where: { id, status: 'DIAJUKAN' } });
  if (hasil.count === 0) throw new HttpError(409, 'Status pemesanan sudah berubah, data tidak dapat dihapus. Muat ulang halaman.');

  res.json({ message: 'Pemesanan berhasil dihapus' });
});

module.exports = { daftar, detail, buat, ubah, hapus };
