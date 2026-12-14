// CRUD Armada Buggy, Relasi Many-to-Many RuteBuggy, & Endpoint Options Buggy (Orang 4)
const prisma = require('../lib/prisma');
const { HttpError, asyncHandler } = require('../lib/httpError');

const TX_OPTIONS = { maxWait: 10000, timeout: 20000 };

const INCLUDE_BUGGY = {
  ruteHalte: {
    orderBy: { urutanPemberhentian: 'asc' },
    include: {
      halte: { select: { id: true, kodeHalte: true, namaHalte: true, zona: true } },
    },
  },
  _count: {
    select: { pemesanan: true },
  },
};

function parseId(raw, label = 'ID buggy') {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(400, `${label} harus berupa angka bulat positif`);
  }
  return id;
}

const teksKosong = (v) => typeof v !== 'string' || v.trim() === '';

function parseHalteIds(raw) {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    throw new HttpError(400, 'Validasi gagal', [
      { field: 'halteIds', message: 'halteIds harus berupa array ID halte' },
    ]);
  }
  const unik = [];
  const seen = new Set();
  for (const item of raw) {
    const id = Number(item);
    if (!Number.isInteger(id) || id <= 0) {
      throw new HttpError(400, 'Validasi gagal', [
        { field: 'halteIds', message: 'Setiap ID halte harus berupa angka bulat positif' },
      ]);
    }
    if (!seen.has(id)) {
      seen.add(id);
      unik.push(id);
    }
  }
  return unik;
}

function validasiBody(body = {}, isUpdate = false) {
  const errors = [];
  if (teksKosong(body.kodeUnit)) {
    errors.push({ field: 'kodeUnit', message: 'Kode unit buggy wajib diisi' });
  }
  if (teksKosong(body.namaBuggy)) {
    errors.push({ field: 'namaBuggy', message: 'Nama buggy wajib diisi' });
  }

  const kapasitasMaks = Number(body.kapasitasMaks);
  if (!Number.isInteger(kapasitasMaks) || kapasitasMaks <= 0) {
    errors.push({ field: 'kapasitasMaks', message: 'Kapasitas maksimal harus angka bulat lebih dari 0' });
  }

  let slotTersedia = kapasitasMaks;
  if (isUpdate && body.slotTersedia !== undefined) {
    slotTersedia = Number(body.slotTersedia);
    if (!Number.isInteger(slotTersedia) || slotTersedia < 0) {
      errors.push({ field: 'slotTersedia', message: 'Slot tersedia harus angka bulat >= 0' });
    } else if (Number.isInteger(kapasitasMaks) && slotTersedia > kapasitasMaks) {
      errors.push({ field: 'slotTersedia', message: 'Slot tersedia tidak boleh melebihi kapasitas maksimal' });
    }
  }

  if (errors.length > 0) throw new HttpError(400, 'Validasi gagal', errors);

  const halteIds = parseHalteIds(body.halteIds);

  return {
    kodeUnit: body.kodeUnit.trim().toUpperCase(),
    namaBuggy: body.namaBuggy.trim(),
    kapasitasMaks,
    slotTersedia,
    statusAktif: body.statusAktif === undefined ? true : Boolean(body.statusAktif),
    halteIds,
  };
}

async function pastikanHalteAda(client, halteIds) {
  if (!halteIds || halteIds.length === 0) return;
  const ditemukan = await client.halte.findMany({
    where: { id: { in: halteIds } },
    select: { id: true },
  });
  if (ditemukan.length !== halteIds.length) {
    throw new HttpError(400, 'Sebagian ID halte pada rute tidak ditemukan di database', [
      { field: 'halteIds', message: 'Pastikan seluruh halte yang dipilih valid' },
    ]);
  }
}

// GET /api/buggy
const daftar = asyncHandler(async (req, res) => {
  const data = await prisma.buggy.findMany({
    orderBy: { id: 'asc' },
    include: INCLUDE_BUGGY,
  });
  res.json({ data });
});

// GET /api/buggy/options dan GET /api/options/buggy
const options = asyncHandler(async (req, res) => {
  const where = req.query.all === 'true' ? {} : { statusAktif: true };
  const data = await prisma.buggy.findMany({
    where,
    orderBy: { kodeUnit: 'asc' },
    select: {
      id: true,
      kodeUnit: true,
      namaBuggy: true,
      kapasitasMaks: true,
      slotTersedia: true,
      statusAktif: true,
    },
  });
  res.json({ data });
});

// GET /api/buggy/:id
const detail = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const data = await prisma.buggy.findUnique({
    where: { id },
    include: INCLUDE_BUGGY,
  });
  if (!data) throw new HttpError(404, `Buggy dengan id ${id} tidak ditemukan`);
  res.json({ data });
});

// POST /api/buggy -> buat unit buggy + relasi Many-to-Many RuteBuggy
const buat = asyncHandler(async (req, res) => {
  const d = validasiBody(req.body, false);
  await pastikanHalteAda(prisma, d.halteIds);

  const data = await prisma.buggy.create({
    data: {
      kodeUnit: d.kodeUnit,
      namaBuggy: d.namaBuggy,
      kapasitasMaks: d.kapasitasMaks,
      slotTersedia: d.kapasitasMaks,
      statusAktif: d.statusAktif,
      ...(d.halteIds && d.halteIds.length > 0
        ? {
            ruteHalte: {
              create: d.halteIds.map((halteId, idx) => ({
                halteId,
                urutanPemberhentian: idx + 1,
              })),
            },
          }
        : {}),
    },
    include: INCLUDE_BUGGY,
  });

  res.status(201).json({ message: 'Unit buggy berhasil ditambahkan', data });
});

// PUT /api/buggy/:id -> update data buggy + sinkronkan ulang relasi M:N RuteBuggy dalam transaksi
const ubah = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const d = validasiBody(req.body, true);

  const ada = await prisma.buggy.findUnique({
    where: { id },
    select: { id: true, slotTersedia: true },
  });
  if (!ada) throw new HttpError(404, `Buggy dengan id ${id} tidak ditemukan`);

  await pastikanHalteAda(prisma, d.halteIds);

  // Jika slotTersedia tidak dikirim klien, jaga agar tidak melebihi kapasitasMaks baru
  const slotFinal =
    req.body.slotTersedia !== undefined
      ? d.slotTersedia
      : Math.min(ada.slotTersedia, d.kapasitasMaks);

  const data = await prisma.$transaction(async (tx) => {
    await tx.buggy.update({
      where: { id },
      data: {
        kodeUnit: d.kodeUnit,
        namaBuggy: d.namaBuggy,
        kapasitasMaks: d.kapasitasMaks,
        slotTersedia: slotFinal,
        statusAktif: d.statusAktif,
      },
    });

    if (d.halteIds !== undefined) {
      await tx.ruteBuggy.deleteMany({ where: { buggyId: id } });
      if (d.halteIds.length > 0) {
        await tx.ruteBuggy.createMany({
          data: d.halteIds.map((halteId, idx) => ({
            buggyId: id,
            halteId,
            urutanPemberhentian: idx + 1,
          })),
        });
      }
    }

    return tx.buggy.findUnique({ where: { id }, include: INCLUDE_BUGGY });
  }, TX_OPTIONS);

  res.json({ message: 'Unit buggy berhasil diperbarui', data });
});

// DELETE /api/buggy/:id -> cegah hapus jika masih memiliki riwayat pemesanan
const hapus = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const buggy = await prisma.buggy.findUnique({
    where: { id },
    include: {
      _count: { select: { pemesanan: true } },
    },
  });
  if (!buggy) throw new HttpError(404, `Buggy dengan id ${id} tidak ditemukan`);

  if (buggy._count.pemesanan > 0) {
    throw new HttpError(
      409,
      `Unit ${buggy.kodeUnit} tidak dapat dihapus karena masih memiliki ${buggy._count.pemesanan} riwayat pemesanan. Nonaktifkan status armada saja jika sudah tidak beroperasi.`
    );
  }

  await prisma.buggy.delete({ where: { id } });
  res.json({ message: 'Unit buggy berhasil dihapus' });
});

// PATCH /api/buggy/:id/slot -> sopir mengubah sisa slot (atau delta +1 turun / -1 naik)
const ubahSlot = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const buggy = await prisma.buggy.findUnique({ where: { id } });
  if (!buggy) throw new HttpError(404, `Buggy dengan id ${id} tidak ditemukan`);

  let targetSlot;
  if (req.body.delta !== undefined) {
    const delta = Number(req.body.delta);
    if (!Number.isInteger(delta)) {
      throw new HttpError(400, 'delta harus berupa angka bulat');
    }
    targetSlot = buggy.slotTersedia + delta;
  } else if (req.body.slotTersedia !== undefined) {
    targetSlot = Number(req.body.slotTersedia);
  } else {
    throw new HttpError(400, 'Kirimkan delta atau slotTersedia');
  }

  if (!Number.isInteger(targetSlot) || targetSlot < 0 || targetSlot > buggy.kapasitasMaks) {
    throw new HttpError(
      400,
      `Slot tersedia harus antara 0 sampai ${buggy.kapasitasMaks} kursi.`
    );
  }

  const data = await prisma.buggy.update({
    where: { id },
    data: { slotTersedia: targetSlot },
    include: INCLUDE_BUGGY,
  });

  res.json({ message: 'Slot kursi buggy berhasil diperbarui', data });
});

module.exports = { daftar, options, detail, buat, ubah, ubahSlot, hapus };
