// Endpoint Agregasi Dashboard Monitoring (Orang 4)
// Menghitung rekap seluruh data terfilter lintas halaman pagination
const prisma = require('../lib/prisma');
const { HttpError, asyncHandler } = require('../lib/httpError');

const DAFTAR_STATUS = ['DIAJUKAN', 'DISETUJUI', 'DITOLAK', 'SELESAI'];

function parseBuggyId(raw) {
  if (raw === undefined || raw === '') return null;
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(400, 'Parameter buggyId harus berupa angka bulat positif');
  }
  return id;
}

// GET /api/dashboard/summary?buggyId=
const summary = asyncHandler(async (req, res) => {
  const buggyId = parseBuggyId(req.query.buggyId);
  const wherePemesanan = buggyId ? { buggyId } : {};
  const whereBuggy = buggyId ? { id: buggyId } : {};
  const whereLog = buggyId ? { pemesanan: { buggyId } } : {};

  const [grouped, buggies, recentLogs] = await prisma.$transaction([
    prisma.pemesanan.groupBy({
      by: ['status'],
      where: wherePemesanan,
      _count: { _all: true },
    }),
    prisma.buggy.findMany({
      where: whereBuggy,
      orderBy: { kodeUnit: 'asc' },
      select: {
        id: true,
        kodeUnit: true,
        namaBuggy: true,
        kapasitasMaks: true,
        slotTersedia: true,
        statusAktif: true,
      },
    }),
    prisma.logTransaksi.findMany({
      where: whereLog,
      take: 5,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: {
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

  const perStatus = Object.fromEntries(DAFTAR_STATUS.map((s) => [s, 0]));
  let totalPemesanan = 0;
  for (const row of grouped) {
    const jumlah = row._count._all;
    perStatus[row.status] = jumlah;
    totalPemesanan += jumlah;
  }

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

module.exports = { summary };
