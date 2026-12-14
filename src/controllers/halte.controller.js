// CRUD Master Halte & Endpoint Dropdown Options Halte (Orang 4)
const prisma = require('../lib/prisma');
const { HttpError, asyncHandler } = require('../lib/httpError');

function parseId(raw, label = 'ID halte') {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(400, `${label} harus berupa angka bulat positif`);
  }
  return id;
}

const teksKosong = (v) => typeof v !== 'string' || v.trim() === '';

function validasiBody(body = {}) {
  const errors = [];
  if (teksKosong(body.kodeHalte)) {
    errors.push({ field: 'kodeHalte', message: 'Kode halte wajib diisi' });
  }
  if (teksKosong(body.namaHalte)) {
    errors.push({ field: 'namaHalte', message: 'Nama halte wajib diisi' });
  }
  if (teksKosong(body.zona)) {
    errors.push({ field: 'zona', message: 'Zona halte wajib diisi' });
  }
  if (errors.length > 0) throw new HttpError(400, 'Validasi gagal', errors);

  return {
    kodeHalte: body.kodeHalte.trim().toUpperCase(),
    namaHalte: body.namaHalte.trim(),
    zona: body.zona.trim(),
  };
}

// GET /api/halte
const daftar = asyncHandler(async (req, res) => {
  const data = await prisma.halte.findMany({
    orderBy: { id: 'asc' },
    include: {
      _count: {
        select: {
          ruteBuggy: true,
          pemesananAsal: true,
          pemesananTujuan: true,
        },
      },
    },
  });
  res.json({ data });
});

// GET /api/halte/options dan GET /api/options/halte (?buggyId= opsional)
const options = asyncHandler(async (req, res) => {
  if (req.query.buggyId !== undefined && req.query.buggyId !== '') {
    const buggyId = parseId(req.query.buggyId, 'buggyId');
    const rute = await prisma.ruteBuggy.findMany({
      where: { buggyId },
      orderBy: { urutanPemberhentian: 'asc' },
      include: {
        halte: {
          select: { id: true, kodeHalte: true, namaHalte: true, zona: true },
        },
      },
    });
    const data = rute.map((r) => ({
      ...r.halte,
      urutanPemberhentian: r.urutanPemberhentian,
    }));
    return res.json({ data });
  }

  const data = await prisma.halte.findMany({
    orderBy: { namaHalte: 'asc' },
    select: { id: true, kodeHalte: true, namaHalte: true, zona: true },
  });
  res.json({ data });
});

// GET /api/halte/:id
const detail = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const data = await prisma.halte.findUnique({
    where: { id },
    include: {
      ruteBuggy: {
        include: {
          buggy: { select: { id: true, kodeUnit: true, namaBuggy: true, statusAktif: true } },
        },
      },
      _count: {
        select: { ruteBuggy: true, pemesananAsal: true, pemesananTujuan: true },
      },
    },
  });
  if (!data) throw new HttpError(404, `Halte dengan id ${id} tidak ditemukan`);
  res.json({ data });
});

// POST /api/halte
const buat = asyncHandler(async (req, res) => {
  const d = validasiBody(req.body);
  const data = await prisma.halte.create({ data: d });
  res.status(201).json({ message: 'Halte berhasil ditambahkan', data });
});

// PUT /api/halte/:id
const ubah = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const d = validasiBody(req.body);

  const ada = await prisma.halte.findUnique({ where: { id }, select: { id: true } });
  if (!ada) throw new HttpError(404, `Halte dengan id ${id} tidak ditemukan`);

  const data = await prisma.halte.update({ where: { id }, data: d });
  res.json({ message: 'Halte berhasil diperbarui', data });
});

// DELETE /api/halte/:id -> cegah hapus jika masih dipakai di rute buggy atau pemesanan
const hapus = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const halte = await prisma.halte.findUnique({
    where: { id },
    include: {
      _count: {
        select: {
          ruteBuggy: true,
          pemesananAsal: true,
          pemesananTujuan: true,
        },
      },
    },
  });
  if (!halte) throw new HttpError(404, `Halte dengan id ${id} tidak ditemukan`);

  const totalPemesanan = halte._count.pemesananAsal + halte._count.pemesananTujuan;
  if (totalPemesanan > 0) {
    throw new HttpError(
      409,
      `Halte ${halte.kodeHalte} tidak dapat dihapus karena masih tercatat pada ${totalPemesanan} pemesanan.`
    );
  }
  if (halte._count.ruteBuggy > 0) {
    throw new HttpError(
      409,
      `Halte ${halte.kodeHalte} tidak dapat dihapus karena masih digunakan pada ${halte._count.ruteBuggy} rute armada buggy.`
    );
  }

  await prisma.halte.delete({ where: { id } });
  res.json({ message: 'Halte berhasil dihapus' });
});

module.exports = { daftar, options, detail, buat, ubah, hapus };
