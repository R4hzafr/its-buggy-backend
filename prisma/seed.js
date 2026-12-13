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
  { kodeHalte: 'GBU', namaHalte: 'Gerbang Utama ITS', zona: 'Gerbang' },
  { kodeHalte: 'REK', namaHalte: 'Rektorat', zona: 'Akademik' },
  { kodeHalte: 'PER', namaHalte: 'Perpustakaan Pusat', zona: 'Akademik' },
  { kodeHalte: 'DTI', namaHalte: 'Departemen Teknologi Informasi', zona: 'Akademik' },
  { kodeHalte: 'TEL', namaHalte: 'Departemen Teknik Elektro', zona: 'Akademik' },
  { kodeHalte: 'MSJ', namaHalte: 'Masjid Manarul Ilmi', zona: 'Fasilitas' },
  { kodeHalte: 'SCR', namaHalte: 'Student Center', zona: 'Fasilitas' },
  { kodeHalte: 'ASR', namaHalte: 'Asrama Mahasiswa', zona: 'Asrama' },
];

// Rute tiap buggy = urutan halte yang dilalui
const ruteData = {
  'B-01': ['GBU', 'REK', 'PER', 'DTI', 'TEL'],
  'B-02': ['DTI', 'PER', 'SCR', 'MSJ', 'ASR'],
  'B-03': ['GBU', 'REK', 'MSJ', 'SCR', 'ASR'],
  'B-04': ['DTI', 'TEL', 'PER'],
};

// Urutan array = urutan kejadian (dipakai untuk menghitung jejak slot di log)
const pemesananData = [
  { pemesan: 'Aditya Pratama', buggy: 'B-01', asal: 'GBU', tujuan: 'DTI', status: 'DIAJUKAN', catatan: 'Menuju kelas pagi',
    penumpang: [['Aditya Pratama', '5027241001'], ['Bagas Wicaksono', '5027241002']] },
  { pemesan: 'Citra Lestari', buggy: 'B-04', asal: 'DTI', tujuan: 'PER', status: 'DIAJUKAN', catatan: 'Kerja kelompok di perpustakaan',
    penumpang: [['Citra Lestari', '5027241003'], ['Dimas Saputra', '5027241004'], ['Eka Putri', '5027241005']] },
  { pemesan: 'Fajar Nugroho', buggy: 'B-04', asal: 'DTI', tujuan: 'TEL', status: 'DIAJUKAN',
    penumpang: [['Fajar Nugroho', '5027241006'], ['Gita Ramadhani', '5027241007'], ['Hendra Kusuma', '5027241008']] },
  { pemesan: 'Indah Permata', buggy: 'B-01', asal: 'REK', tujuan: 'TEL', status: 'DISETUJUI',
    penumpang: [['Indah Permata', '5027241009'], ['Joko Santoso', '5027241010']] },
  { pemesan: 'Kartika Sari', buggy: 'B-02', asal: 'DTI', tujuan: 'ASR', status: 'DISETUJUI',
    penumpang: [['Kartika Sari', '5027241011'], ['Lukman Hakim', '5027241012'], ['Maya Anggraini', '5027241013']] },
  { pemesan: 'Nanda Firmansyah', buggy: 'B-03', asal: 'GBU', tujuan: 'MSJ', status: 'DITOLAK', alasan: 'Buggy sedang perawatan',
    penumpang: [['Nanda Firmansyah', '5027241014'], ['Oki Prasetyo', '5027241015']] },
  { pemesan: 'Putri Ayu', buggy: 'B-03', asal: 'SCR', tujuan: 'ASR', status: 'SELESAI',
    penumpang: [['Putri Ayu', '5027241016'], ['Rizky Maulana', '5027241017'], ['Sinta Dewi', '5027241018'], ['Taufik Hidayat', '5027241019']] },
];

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
