const prisma = require('../lib/prisma');
const { HttpError, asyncHandler } = require('../lib/httpError');

const TX_OPTIONS = { maxWait: 10000, timeout: 20000 };

const INCLUDE_HASIL = {
  buggy: true,
  halteAsal: true,
  halteTujuan: true,
};

function parseId(raw) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'ID pemesanan harus berupa angka bulat positif');
  return id;
}

function pesanTransisiTidakValid(aksi, statusSaatIni) {
  const sudah = {
    setujui: { DISETUJUI: 'Pemesanan ini sudah disetujui dan tidak dapat disetujui ulang.' },
    tolak: { DITOLAK: 'Pemesanan ini sudah ditolak dan tidak dapat ditolak ulang.' },
    selesai: { SELESAI: 'Pemesanan ini sudah selesai dan tidak dapat diselesaikan ulang.' },
  };
  if (sudah[aksi][statusSaatIni]) return sudah[aksi][statusSaatIni];

  const syarat = { setujui: 'DIAJUKAN', tolak: 'DIAJUKAN', selesai: 'DISETUJUI' };
  return `Aksi ${aksi} hanya dapat dilakukan pada pemesanan berstatus ${syarat[aksi]} (status saat ini: ${statusSaatIni}).`;
}

/**
 * Menjalankan satu perpindahan status di dalam transaksi atomik.
 * @param {object} opt
 * @param {number} opt.id          id pemesanan
 * @param {string} opt.aksi        'setujui' | 'tolak' | 'selesai'
 * @param {string} opt.dari        status awal yang diwajibkan
 * @param {string} opt.ke          status tujuan
 * @param {number} opt.arahSlot    -1 = kurangi slot, +1 = kembalikan slot, 0 = tidak mengubah slot
 * @param {string} opt.keterangan  catatan untuk LogTransaksi
 */
async function jalankanTransisi({ id, aksi, dari, ke, arahSlot, keterangan }) {
  return prisma.$transaction(async (tx) => {
    const pesanan = await tx.pemesanan.findUnique({
      where: { id },
      select: { id: true, status: true, jumlahKursi: true, buggyId: true },
    });
    if (!pesanan) throw new HttpError(404, `Pemesanan dengan id ${id} tidak ditemukan`);

    // Aturan 1 & 3: cek status saat ini
    if (pesanan.status !== dari) {
      throw new HttpError(409, pesanTransisiTidakValid(aksi, pesanan.status));
    }

    // Ubah status dengan syarat "status masih = dari". Jika 2 klik datang bersamaan, hanya satu yang lolos (count = 1), yang lain count = 0 -> ditolak (anti klik ganda).
    const ubah = await tx.pemesanan.updateMany({ where: { id, status: dari }, data: { status: ke } });
    if (ubah.count === 0) {
      throw new HttpError(409, 'Status pemesanan sudah berubah oleh proses lain. Muat ulang halaman.');
    }

    if (arahSlot === -1) {
      // Aturan 2: kurangi slot HANYA jika masih cukup (kondisi dicek di database, atomik)
      const potong = await tx.buggy.updateMany({
        where: { id: pesanan.buggyId, slotTersedia: { gte: pesanan.jumlahKursi } },
        data: { slotTersedia: { decrement: pesanan.jumlahKursi } },
      });
      if (potong.count === 0) {
        const buggy = await tx.buggy.findUnique({ where: { id: pesanan.buggyId }, select: { kodeUnit: true, slotTersedia: true } });

        throw new HttpError(
          400,
          `Slot tidak cukup: Buggy ${buggy ? buggy.kodeUnit : pesanan.buggyId} hanya tersisa ${buggy ? buggy.slotTersedia : 0} slot, sedangkan pemesanan membutuhkan ${pesanan.jumlahKursi} kursi.`
        );
      }
    } else if (arahSlot === 1) {
      await tx.buggy.update({
        where: { id: pesanan.buggyId },
        data: { slotTersedia: { increment: pesanan.jumlahKursi } },
      });
    }

    // Catat log: aksi, perubahan slot (+/-/0), dan sisa slot buggy setelah aksi
    const buggyAkhir = await tx.buggy.findUnique({ where: { id: pesanan.buggyId }, select: { slotTersedia: true } });
    await tx.logTransaksi.create({
      data: {
        pemesananId: id,
        aksi: aksi.toUpperCase(), // SETUJUI | TOLAK | SELESAI
        perubahanSlot: arahSlot * pesanan.jumlahKursi,
        sisaSlotAkhir: buggyAkhir.slotTersedia,
        keterangan,
      },
    });

    return tx.pemesanan.findUnique({ where: { id }, include: INCLUDE_HASIL });
  }, TX_OPTIONS);
}

// PATCH /api/pemesanan/:id/setujui
const setujui = asyncHandler(async (req, res) => {
  const data = await jalankanTransisi({
    id: parseId(req.params.id),
    aksi: 'setujui',
    dari: 'DIAJUKAN',
    ke: 'DISETUJUI',
    arahSlot: -1,
    keterangan: 'Pemesanan disetujui, slot dikurangi',
  });
  res.json({ message: 'Pemesanan berhasil disetujui', data });
});

// PATCH /api/pemesanan/:id/tolak   
const tolak = asyncHandler(async (req, res) => {
  const alasan = typeof req.body?.alasan === 'string' ? req.body.alasan.trim() : '';
  const data = await jalankanTransisi({
    id: parseId(req.params.id),
    aksi: 'tolak',
    dari: 'DIAJUKAN',
    ke: 'DITOLAK',
    arahSlot: 0,
    keterangan: alasan ? `Pemesanan ditolak: ${alasan}` : 'Pemesanan ditolak',
  });
  res.json({ message: 'Pemesanan berhasil ditolak', data });
});

// PATCH /api/pemesanan/:id/selesai
const selesai = asyncHandler(async (req, res) => {
  const data = await jalankanTransisi({
    id: parseId(req.params.id),
    aksi: 'selesai',
    dari: 'DISETUJUI',
    ke: 'SELESAI',
    arahSlot: 1,
    keterangan: 'Penumpang turun, slot dikembalikan',
  });
  res.json({ message: 'Pemesanan selesai, slot dikembalikan', data });
});

module.exports = { setujui, tolak, selesai };
