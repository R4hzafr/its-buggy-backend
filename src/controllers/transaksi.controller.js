// ============================================================================
// TRANSAKSI PERUBAHAN STATUS PEMESANAN & 3 ATURAN BISNIS WAJIB — (ORANG 3)
// File: src/controllers/transaksi.controller.js
// Tugas utama file ini:
//   Menangani seluruh perpindahan status pemesanan di dalam `prisma.$transaction` (atomik):
//   1. PATCH /api/pemesanan/:id/setujui -> DIAJUKAN ke DISETUJUI (kurangi slotTersedia buggy + catat log)
//   2. PATCH /api/pemesanan/:id/tolak   -> DIAJUKAN ke DITOLAK   (slot tetap + catat alasan di log)
//   3. PATCH /api/pemesanan/:id/selesai -> DISETUJUI ke SELESAI  (kembalikan slotTersedia buggy + catat log)
//
// 3 Aturan Bisnis yang Dijaga Ketat di Sini:
//   - Aturan 1 (State Machine): DIAJUKAN hanya bisa ke DISETUJUI/DITOLAK; DISETUJUI hanya ke SELESAI; DITOLAK & SELESAI final.
//   - Aturan 2 (Cek Batas Slot & Rollback): Jika slotTersedia < jumlahKursi saat Setujui -> tolak 400 & rollback status.
//   - Aturan 3 (Anti Tindakan Ganda / Double-Click): Request berulang pada status yang sudah berubah -> tolak 409 Conflict.
// ============================================================================

const prisma = require('../lib/prisma');
const { HttpError, asyncHandler } = require('../lib/httpError');

// Pengaturan timeout transaksi Prisma ke cloud Neon (maks tunggu koneksi 10 detik, maks jalan 20 detik)
const TX_OPTIONS = { maxWait: 10000, timeout: 20000 };

// Relasi yang ikut dikembalikan setelah status berhasil berubah agar UI Frontend langsung ter-update
const INCLUDE_HASIL = {
  buggy: true,
  halteAsal: true,
  halteTujuan: true,
};

// Validasi parameter :id dari URL harus angka bulat positif
function parseId(raw) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'ID pemesanan harus berupa angka bulat positif');
  return id;
}

// Helper pembuat pesan error 409 Conflict yang spesifik & mudah dipahami pengguna:
// Membedakan pesan antara "diklik ulang pada aksi yang sama" vs "melompati alur status yang salah"
function pesanTransisiTidakValid(aksi, statusSaatIni) {
  // Kasus 1: Aksi yang sama dikirim dua kali (misal pesanan sudah DISETUJUI tapi diklik Setujui lagi)
  const sudah = {
    setujui: { DISETUJUI: 'Pemesanan ini sudah disetujui dan tidak dapat disetujui ulang.' },
    tolak: { DITOLAK: 'Pemesanan ini sudah ditolak dan tidak dapat ditolak ulang.' },
    selesai: { SELESAI: 'Pemesanan ini sudah selesai dan tidak dapat diselesaikan ulang.' },
  };
  if (sudah[aksi][statusSaatIni]) return sudah[aksi][statusSaatIni];

  // Kasus 2: Alur lompat status yang dilarang (misal pesanan masih DIAJUKAN langsung diklik Selesai, atau sudah DITOLAK mau Disetujui)
  const syarat = { setujui: 'DIAJUKAN', tolak: 'DIAJUKAN', selesai: 'DISETUJUI' };
  return `Aksi ${aksi} hanya dapat dilakukan pada pemesanan berstatus ${syarat[aksi]} (status saat ini: ${statusSaatIni}).`;
}

/**
 * Fungsi inti: menjalankan satu perpindahan status + update slot kursi + pencatatan LogTransaksi
 * di dalam SATU transaksi database atomik (`prisma.$transaction`).
 * Artinya: semua langkah di bawah ini berhasil bersama-sama, ATAU jika ada 1 saja error yang dilempar,
 * PostgreSQL otomatis membatalkan (ROLLBACK) seluruh perubahan ke kondisi semula!
 *
 * @param {object} opt
 * @param {number} opt.id          ID pemesanan
 * @param {string} opt.aksi        'setujui' | 'tolak' | 'selesai'
 * @param {string} opt.dari        Status awal yang wajib dimiliki pesanan saat ini
 * @param {string} opt.ke          Status tujuan setelah aksi berhasil
 * @param {number} opt.arahSlot    -1 = kurangi slot (setujui), +1 = kembalikan slot (selesai), 0 = slot tetap (tolak)
 * @param {string} opt.keterangan  Teks catatan untuk disimpan ke tabel LogTransaksi
 */
async function jalankanTransisi({ id, aksi, dari, ke, arahSlot, keterangan }) {
  return prisma.$transaction(async (tx) => {
    // LANGKAH 1: Ambil data pemesanan di dalam konteks transaksi (`tx`)
    const pesanan = await tx.pemesanan.findUnique({
      where: { id },
      select: { id: true, status: true, jumlahKursi: true, buggyId: true },
    });
    // Jika ID tidak ditemukan di database -> lempar 404 Not Found
    if (!pesanan) throw new HttpError(404, `Pemesanan dengan id ${id} tidak ditemukan`);

    // LANGKAH 2 (Aturan Bisnis 1 & 3): Pastikan status saat ini sesuai syarat (`dari`).
    // Jika tidak cocok (misal sudah pernah disetujui atau sudah selesai) -> tolak 409 Conflict!
    if (pesanan.status !== dari) {
      throw new HttpError(409, pesanTransisiTidakValid(aksi, pesanan.status));
    }

    // LANGKAH 3 (Pengaman Concurrency / Anti Double-Click di Level Database):
    // Gunakan `updateMany` dengan syarat ganda `where: { id, status: dari }`.
    // Kenapa tidak pakai `update({ where: { id } })` biasa?
    // Karena jika 2 klik/request datang di milidetik yang sama persis, keduanya bisa lolos pengecekan Langkah 2.
    // Dengan syarat `status: dari` di SQL UPDATE, database mengunci baris tersebut sehingga HANYA request pertama
    // yang berhasil mengubah status (`ubah.count === 1`), sedangkan request kedua mendapat `ubah.count === 0`
    // dan langsung ditolak 409 Conflict (slot kursi dijamin tidak akan terpotong 2 kali!).
    const ubah = await tx.pemesanan.updateMany({ where: { id, status: dari }, data: { status: ke } });
    if (ubah.count === 0) {
      throw new HttpError(409, 'Status pemesanan sudah berubah oleh proses lain. Muat ulang halaman.');
    }

    // LANGKAH 4: Pembaruan `slotTersedia` pada tabel Buggy sesuai `arahSlot`
    if (arahSlot === -1) {
      // KASUS SETUJUI (Aturan Bisnis 2 — Cek Batas Slot Secara Atomik):
      // Kurangi (`decrement`) slotTersedia HANYA JIKA di database `slotTersedia >= jumlahKursi` (`gte`).
      const potong = await tx.buggy.updateMany({
        where: { id: pesanan.buggyId, slotTersedia: { gte: pesanan.jumlahKursi } },
        data: { slotTersedia: { decrement: pesanan.jumlahKursi } },
      });

      // Jika `potong.count === 0`, berarti sisa kursi buggy TIDAK CUKUP!
      if (potong.count === 0) {
        // Ambil info kodeUnit & sisa slot terbaru untuk ditampilkan pada pesan error yang informatif
        const buggy = await tx.buggy.findUnique({ where: { id: pesanan.buggyId }, select: { kodeUnit: true, slotTersedia: true } });

        // Lempar 400 Bad Request -> PENTING: karena kita melempar error di dalam `prisma.$transaction`,
        // maka perubahan status pesanan menjadi DISETUJUI pada Langkah 3 tadi OTOMATIS DI-ROLLBACK
        // kembali menjadi DIAJUKAN! Data tetap 100% konsisten.
        throw new HttpError(
          400,
          `Slot tidak cukup: Buggy ${buggy ? buggy.kodeUnit : pesanan.buggyId} hanya tersisa ${buggy ? buggy.slotTersedia : 0} slot, sedangkan pemesanan membutuhkan ${pesanan.jumlahKursi} kursi.`
        );
      }
    } else if (arahSlot === 1) {
      // KASUS SELESAI: Penumpang sudah turun di halte tujuan -> kembalikan (`increment`) kursi ke `slotTersedia` buggy
      await tx.buggy.update({
        where: { id: pesanan.buggyId },
        data: { slotTersedia: { increment: pesanan.jumlahKursi } },
      });
    }
    // (Jika arahSlot === 0 yaitu KASUS TOLAK, slot kursi buggy tidak diubah sama sekali)

    // LANGKAH 5: Catat jejak audit ke tabel `LogTransaksi`
    // Baca sisa slot terbaru setelah langkah di atas supaya angka `sisaSlotAkhir` di log benar-benar akurat
    const buggyAkhir = await tx.buggy.findUnique({ where: { id: pesanan.buggyId }, select: { slotTersedia: true } });
    await tx.logTransaksi.create({
      data: {
        pemesananId: id,
        aksi: aksi.toUpperCase(), // Disimpan kapital: 'SETUJUI' | 'TOLAK' | 'SELESAI'
        perubahanSlot: arahSlot * pesanan.jumlahKursi, // Contoh: -2 saat setujui, 0 saat tolak, +2 saat selesai
        sisaSlotAkhir: buggyAkhir.slotTersedia,
        keterangan,
      },
    });

    // LANGKAH 6: Kembalikan data pemesanan terbaru beserta relasi buggy & halte asal/tujuan
    return tx.pemesanan.findUnique({ where: { id }, include: INCLUDE_HASIL });
  }, TX_OPTIONS);
}

// ----------------------------------------------------------------------------
// 1. PATCH /api/pemesanan/:id/setujui
//    Transisi: DIAJUKAN -> DISETUJUI | Efek Slot: dikurangi (-jumlahKursi)
// ----------------------------------------------------------------------------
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

// ----------------------------------------------------------------------------
// 2. PATCH /api/pemesanan/:id/tolak
//    Transisi: DIAJUKAN -> DITOLAK | Efek Slot: tidak berubah (0)
// ----------------------------------------------------------------------------
const tolak = asyncHandler(async (req, res) => {
  // Baca alasan penolakan opsional dari body JSON (jika sopir/operator mengisi alasan)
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

// ----------------------------------------------------------------------------
// 3. PATCH /api/pemesanan/:id/selesai
//    Transisi: DISETUJUI -> SELESAI | Efek Slot: dikembalikan (+jumlahKursi)
// ----------------------------------------------------------------------------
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
