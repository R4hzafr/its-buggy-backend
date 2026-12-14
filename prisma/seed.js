// Seed awal: 4 Buggy, 8 Halte kampus, RuteBuggy (M:N), dan 7 Pemesanan contoh (semua status).
// PERHATIAN: seed MENGOSONGKAN seluruh tabel lebih dulu, lalu mengisi ulang (ID kembali mulai dari 1).
//
// Skenario uji siap pakai setelah seed:
//  - Positive  : setujui pemesanan #1 (B-01 sisa slot 4, butuh 2 kursi) -> 200
//  - Negative  : B-04 berkapasitas 4. Setujui #2 (3 kursi) -> sisa 1. Setujui #3 (3 kursi) -> 400 + rollback
//  - Klik ulang: setujui #4 yang sudah DISETUJUI -> 409
require('dotenv').config();
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const buggyData = [
  { kodeUnit: 'B-01', namaBuggy: 'Buggy Merah', kapasitasMaks: 6 },
  { kodeUnit: 'B-02', namaBuggy: 'Buggy Biru', kapasitasMaks: 6 },
  { kodeUnit: 'B-03', namaBuggy: 'Buggy Hijau', kapasitasMaks: 8 },
  { kodeUnit: 'B-04', namaBuggy: 'Buggy Kuning', kapasitasMaks: 4 },
];

const halteData = [
  { kodeHalte: 'FTSPK', namaHalte: 'FTSPK (Teknik Geomatika - PWK)', zona: 'Akademik' },
  { kodeHalte: 'REK', namaHalte: 'Rektorat', zona: 'Administrasi' },
  { kodeHalte: 'FSAD', namaHalte: 'FSAD', zona: 'Akademik' },
  { kodeHalte: 'GOR', namaHalte: 'GOR Pertamina', zona: 'Olahraga' },
  { kodeHalte: 'MSJ', namaHalte: 'Masjid Manarul Ilmi', zona: 'Fasilitas' },
  { kodeHalte: 'FTEIC', namaHalte: 'FTEIC (Sistem Informasi - Teknik Informatika)', zona: 'Akademik' },
  { kodeHalte: 'FTI', namaHalte: 'FTI', zona: 'Akademik' },
  { kodeHalte: 'ASR', namaHalte: 'Asrama Mahasiswa', zona: 'Asrama' },
  { kodeHalte: 'RS', namaHalte: 'RS ITS', zona: 'Kesehatan' },
  { kodeHalte: 'FTK', namaHalte: 'FTK', zona: 'Akademik' },
  { kodeHalte: 'FDKBD', namaHalte: 'FDKBD', zona: 'Akademik' },
  { kodeHalte: 'ROB', namaHalte: 'Robotika', zona: 'Riset' },
  { kodeHalte: 'PENS', namaHalte: 'PENS', zona: 'Politeknik' },
  { kodeHalte: 'PPNS', namaHalte: 'PPNS', zona: 'Politeknik' },
];

// Rute tiap buggy = urutan halte yang dilalui (Many-to-Many RuteBuggy)
const ruteData = {
  'B-01': ['MSJ', 'FTEIC', 'FTI', 'ASR'],            // Buggy Merah
  'B-02': ['ROB', 'FTSPK', 'PENS', 'PPNS'],          // Buggy Biru
  'B-03': ['FTSPK', 'REK', 'FSAD', 'GOR'],           // Buggy Hijau
  'B-04': ['FTI', 'RS', 'FTK', 'FTEIC', 'FDKBD'],    // Buggy Kuning
};

// Mulai dari 0 pemesanan agar setiap NRP mahasiswa & setiap sopir buggy mulai dari kondisi bersih (kursi penuh)
const pemesananData = [];

const jamLalu = (n) => new Date(Date.now() - n * 60 * 60 * 1000);

async function main() {
  // Kosongkan semua tabel + reset ID
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "LogTransaksi", "DetailPenumpang", "Pemesanan", "RuteBuggy", "Halte", "Buggy" RESTART IDENTITY CASCADE'
  );

  const buggyByKode = {};
  for (const b of buggyData) {
    buggyByKode[b.kodeUnit] = await prisma.buggy.create({ data: { ...b, slotTersedia: b.kapasitasMaks, statusAktif: true } });
  }

  const halteByKode = {};
  for (const h of halteData) {
    halteByKode[h.kodeHalte] = await prisma.halte.create({ data: h });
  }

  for (const [kodeUnit, daftarHalte] of Object.entries(ruteData)) {
    await prisma.ruteBuggy.createMany({
      data: daftarHalte.map((kode, i) => ({
        buggyId: buggyByKode[kodeUnit].id,
        halteId: halteByKode[kode].id,
        urutanPemberhentian: i + 1,
      })),
    });
  }

  // Slot berjalan per buggy, supaya angka di log konsisten dengan slotTersedia akhir
  const slot = Object.fromEntries(Object.values(buggyByKode).map((b) => [b.id, b.kapasitasMaks]));
  let jamMundur = pemesananData.length * 3;

  for (const p of pemesananData) {
    const buggy = buggyByKode[p.buggy];
    const n = p.penumpang.length;
    const logs = [{ aksi: 'AJUKAN', perubahanSlot: 0, sisaSlotAkhir: slot[buggy.id], keterangan: 'Pemesanan diajukan', createdAt: jamLalu(jamMundur) }];

    if (p.status === 'DITOLAK') {
      logs.push({ aksi: 'TOLAK', perubahanSlot: 0, sisaSlotAkhir: slot[buggy.id], keterangan: `Pemesanan ditolak: ${p.alasan}`, createdAt: jamLalu(jamMundur - 1) });
    }
    if (p.status === 'DISETUJUI' || p.status === 'SELESAI') {
      slot[buggy.id] -= n;
      logs.push({ aksi: 'SETUJUI', perubahanSlot: -n, sisaSlotAkhir: slot[buggy.id], keterangan: 'Pemesanan disetujui, slot dikurangi', createdAt: jamLalu(jamMundur - 1) });
    }
    if (p.status === 'SELESAI') {
      slot[buggy.id] += n;
      logs.push({ aksi: 'SELESAI', perubahanSlot: n, sisaSlotAkhir: slot[buggy.id], keterangan: 'Penumpang turun, slot dikembalikan', createdAt: jamLalu(jamMundur - 2) });
    }

    await prisma.pemesanan.create({
      data: {
        namaPemesan: p.pemesan,
        buggyId: buggy.id,
        halteAsalId: halteByKode[p.asal].id,
        halteTujuanId: halteByKode[p.tujuan].id,
        jumlahKursi: n,
        catatan: p.catatan || null,
        status: p.status,
        createdAt: jamLalu(jamMundur),
        detailPenumpang: { create: p.penumpang.map(([namaPenumpang, nrp]) => ({ namaPenumpang, nrp })) },
        logs: { create: logs },
      },
    });
    jamMundur -= 3;
  }

  // Sinkronkan slotTersedia akhir
  for (const b of Object.values(buggyByKode)) {
    await prisma.buggy.update({ where: { id: b.id }, data: { slotTersedia: slot[b.id] } });
  }

  console.log('Seed selesai:', {
    buggy: buggyData.length,
    halte: halteData.length,
    rute: Object.values(ruteData).flat().length,
    pemesanan: pemesananData.length,
    slotTersedia: Object.fromEntries(Object.entries(buggyByKode).map(([k, b]) => [k, slot[b.id]])),
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
