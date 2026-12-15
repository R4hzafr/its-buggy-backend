// ============================================================================
// BAGIAN 2 / 3 (ORANG 4): CRUD Armada Buggy, Relasi Many-to-Many RuteBuggy,
//                         Endpoint Options Buggy, & Edit Slot Kursi
// File: src/controllers/buggy.controller.js
// Tugas utama file ini:
//   1. Menampilkan semua armada buggy beserta urutan halte di rutenya (GET /api/buggy)
//   2. Menyediakan dropdown unit buggy aktif untuk form pemesanan (GET /api/buggy/options & /api/options/buggy)
//   3. Menampilkan detail 1 unit buggy + rutenya (GET /api/buggy/:id)
//   4. Menambah buggy baru sekaligus membuat relasi Many-to-Many RuteBuggy (POST /api/buggy)
//   5. Mengedit buggy + menyinkronkan ulang RuteBuggy dalam prisma.$transaction (PUT /api/buggy/:id)
//   6. Menghapus buggy dengan proteksi riwayat pemesanan (DELETE /api/buggy/:id)
//   7. Mengubah sisa kursi secara manual oleh sopir via angka langsung atau delta +1/-1 (PATCH /api/buggy/:id/slot)
// ============================================================================

// Import instance tunggal PrismaClient (berbagi 1 connection pool ke Neon)
const prisma = require('../lib/prisma');
// Import HttpError (pelempar error HTTP 400/404/409) & asyncHandler (penangkap error async otomatis)
const { HttpError, asyncHandler } = require('../lib/httpError');

// Pengaturan batas waktu transaksi Prisma ke cloud Neon (tunggu koneksi maks 10 detik, eksekusi transaksi maks 20 detik)
// Penting karena database Neon berada di cloud (bukan localhost) dan bisa mengalami cold-start beberapa detik
const TX_OPTIONS = { maxWait: 10000, timeout: 20000 };

// Konfigurasi relasi (JOIN) standar setiap kali mengambil data Buggy agar selalu konsisten di semua endpoint:
const INCLUDE_BUGGY = {
  // 1. Ambil relasi ke tabel penghubung Many-to-Many (RuteBuggy) yang di schema bernama `ruteHalte`
  ruteHalte: {
    orderBy: { urutanPemberhentian: 'asc' }, // Wajib diurutkan dari pemberhentian ke-1, ke-2, dst.
    include: {
      // Dari tiap baris RuteBuggy, JOIN lagi ke tabel Halte untuk mengambil info haltenya
      halte: { select: { id: true, kodeHalte: true, namaHalte: true, zona: true } },
    },
  },
  // 2. Hitung berapa total transaksi Pemesanan yang pernah memakai unit buggy ini
  _count: {
    select: { pemesanan: true },
  },
};

// Helper validasi parameter ID dari URL (harus bilangan bulat positif >= 1)
function parseId(raw, label = 'ID buggy') {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(400, `${label} harus berupa angka bulat positif`);
  }
  return id;
}

// Helper pengecek string kosong atau bukan string
const teksKosong = (v) => typeof v !== 'string' || v.trim() === '';

// Helper khusus memvalidasi & membersihkan array `halteIds` (misal: [5, 6, 7, 5] -> [5, 6, 7])
// Array `halteIds` ini dikirim Frontend untuk menentukan urutan halte pada rute buggy (Many-to-Many)
function parseHalteIds(raw) {
  // Jika field halteIds tidak dikirim sama sekali (undefined), kembalikan undefined:
  // - Pada POST: artinya buggy dibuat tanpa rute awal
  // - Pada PUT : artinya rute lama TIDAK diubah (tetap dipertahankan)
  if (raw === undefined) return undefined;

  // Jika dikirim tapi bukan array (misal dikirim string atau objek), tolak dengan 400 Bad Request
  if (!Array.isArray(raw)) {
    throw new HttpError(400, 'Validasi gagal', [
      { field: 'halteIds', message: 'halteIds harus berupa array ID halte' },
    ]);
  }

  const unik = [];
  const seen = new Set(); // Set dipakai untuk mendeteksi & membuang ID halte yang kembar
  for (const item of raw) {
    const id = Number(item);
    // Pastikan setiap elemen di dalam array adalah angka bulat positif
    if (!Number.isInteger(id) || id <= 0) {
      throw new HttpError(400, 'Validasi gagal', [
        { field: 'halteIds', message: 'Setiap ID halte harus berupa angka bulat positif' },
      ]);
    }
    // Kenapa duplikat harus dibuang? Karena di schema.prisma tabel RuteBuggy punya aturan
    // @@unique([buggyId, halteId]) -> 1 buggy tidak boleh mendaftarkan halte yang sama 2 kali.
    // Urutan kemunculan pertama tetap terjaga untuk menentukan urutanPemberhentian.
    if (!seen.has(id)) {
      seen.add(id);
      unik.push(id);
    }
  }
  return unik;
}

// Helper validasi body JSON untuk POST (isUpdate = false) dan PUT (isUpdate = true)
function validasiBody(body = {}, isUpdate = false) {
  const errors = [];

  if (teksKosong(body.kodeUnit)) {
    errors.push({ field: 'kodeUnit', message: 'Kode unit buggy wajib diisi' });
  }
  if (teksKosong(body.namaBuggy)) {
    errors.push({ field: 'namaBuggy', message: 'Nama buggy wajib diisi' });
  }

  // Kapasitas kursi maksimal wajib berupa angka bulat > 0 (minimal 1 kursi)
  const kapasitasMaks = Number(body.kapasitasMaks);
  if (!Number.isInteger(kapasitasMaks) || kapasitasMaks <= 0) {
    errors.push({ field: 'kapasitasMaks', message: 'Kapasitas maksimal harus angka bulat lebih dari 0' });
  }

  // Default: saat buggy baru dibuat (POST), slot kursi tersedia otomatis penuh (= kapasitasMaks)
  let slotTersedia = kapasitasMaks;
  // Khusus saat edit (PUT), jika client ikut mengirim nilai slotTersedia baru, validasi nilainya:
  if (isUpdate && body.slotTersedia !== undefined) {
    slotTersedia = Number(body.slotTersedia);
    // Sisa slot boleh 0 (sedang penuh), tapi tidak boleh minus (< 0)
    if (!Number.isInteger(slotTersedia) || slotTersedia < 0) {
      errors.push({ field: 'slotTersedia', message: 'Slot tersedia harus angka bulat >= 0' });
    } else if (Number.isInteger(kapasitasMaks) && slotTersedia > kapasitasMaks) {
      // Sisa kursi kosong tidak mungkin lebih besar daripada total kursi fisik mobilnya!
      errors.push({ field: 'slotTersedia', message: 'Slot tersedia tidak boleh melebihi kapasitas maksimal' });
    }
  }

  // Jika ada error validasi field di atas, langsung hentikan dan balas 400 Bad Request
  if (errors.length > 0) throw new HttpError(400, 'Validasi gagal', errors);

  // Validasi dan deduplikasi array halteIds (jika dikirim)
  const halteIds = parseHalteIds(body.halteIds);

  // Kembalikan objek bersih yang siap disimpan ke Prisma
  return {
    kodeUnit: body.kodeUnit.trim().toUpperCase(), // Standarkan huruf besar, contoh "b-01" -> "B-01"
    namaBuggy: body.namaBuggy.trim(),
    kapasitasMaks,
    slotTersedia,
    // Jika statusAktif tidak dikirim, default-nya true (langsung aktif beroperasi)
    statusAktif: body.statusAktif === undefined ? true : Boolean(body.statusAktif),
    halteIds,
  };
}

// Helper pengecek ke database: memastikan semua ID halte di dalam halteIds benar-benar ada di tabel Halte
// sebelum membuat/mengubah RuteBuggy (agar pesan error jelas & rapi, bukan sekadar error Foreign Key P2003)
async function pastikanHalteAda(client, halteIds) {
  if (!halteIds || halteIds.length === 0) return; // Kalau tidak ada halte yang dikirim, tidak perlu query

  // Karena halteIds sudah unik (hasil parseHalteIds), jumlah baris yang ditemukan di DB
  // HARUS sama persis dengan panjang array halteIds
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

// ----------------------------------------------------------------------------
// 1. GET /api/buggy -> Ambil semua armada buggy beserta rute halte & jumlah pemesanan
// ----------------------------------------------------------------------------
const daftar = asyncHandler(async (req, res) => {
  const data = await prisma.buggy.findMany({
    orderBy: { id: 'asc' },
    include: INCLUDE_BUGGY, // Sertakan ruteHalte (terurut) + _count.pemesanan
  });
  res.json({ data });
});

// ----------------------------------------------------------------------------
// 2. GET /api/buggy/options dan GET /api/options/buggy
//    Endpoint ringan khusus dropdown pilihan buggy di Frontend
// ----------------------------------------------------------------------------
const options = asyncHandler(async (req, res) => {
  // Secara default HANYA menampilkan buggy yang sedang aktif beroperasi ({ statusAktif: true })
  // supaya penumpang tidak bisa memesan buggy yang sedang rusak/nonaktif.
  // Tapi jika Frontend mengirim ?all=true (misal untuk filter riwayat admin), tampilkan semuanya ({}).
  const where = req.query.all === 'true' ? {} : { statusAktif: true };

  const data = await prisma.buggy.findMany({
    where,
    orderBy: { kodeUnit: 'asc' }, // Urutkan B-01, B-02, B-03...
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

// ----------------------------------------------------------------------------
// 3. GET /api/buggy/:id -> Ambil detail 1 unit buggy beserta rutenya
// ----------------------------------------------------------------------------
const detail = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const data = await prisma.buggy.findUnique({
    where: { id },
    include: INCLUDE_BUGGY,
  });
  if (!data) throw new HttpError(404, `Buggy dengan id ${id} tidak ditemukan`);
  res.json({ data });
});

// ----------------------------------------------------------------------------
// 4. POST /api/buggy -> Tambah unit buggy baru + simpan rute Many-to-Many (RuteBuggy)
// ----------------------------------------------------------------------------
const buat = asyncHandler(async (req, res) => {
  const d = validasiBody(req.body, false);       // isUpdate = false (mode tambah baru)
  await pastikanHalteAda(prisma, d.halteIds);    // Cek semua ID halte di rute benar-benar ada di tabel Halte

  // Gunakan fitur Nested Create Prisma: membuat baris di tabel Buggy SEKALIGUS baris-baris di tabel RuteBuggy
  // dalam 1 operasi atomik (kalau salah satu gagal, keduanya batal tersimpan)
  const data = await prisma.buggy.create({
    data: {
      kodeUnit: d.kodeUnit,
      namaBuggy: d.namaBuggy,
      kapasitasMaks: d.kapasitasMaks,
      slotTersedia: d.kapasitasMaks, // Buggy baru mulai dengan kursi penuh
      statusAktif: d.statusAktif,
      // Jika halteIds dikirim dan tidak kosong, langsung buat baris di tabel penghubung RuteBuggy
      ...(d.halteIds && d.halteIds.length > 0
        ? {
            ruteHalte: {
              // Indeks array (idx) diubah menjadi urutanPemberhentian mulai dari 1 (idx + 1)
              // Contoh: halteIds [5, 6, 7] -> halte 5 (urutan 1), halte 6 (urutan 2), halte 7 (urutan 3)
              create: d.halteIds.map((halteId, idx) => ({
                halteId,
                urutanPemberhentian: idx + 1,
              })),
            },
          }
        : {}),
    },
    include: INCLUDE_BUGGY, // Langsung kembalikan data lengkap beserta rute yang baru terbentuk
  });

  // Balas 201 Created
  res.status(201).json({ message: 'Unit buggy berhasil ditambahkan', data });
});

// ----------------------------------------------------------------------------
// 5. PUT /api/buggy/:id -> Update data buggy + sinkronisasi ulang Many-to-Many RuteBuggy
// ----------------------------------------------------------------------------
const ubah = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const d = validasiBody(req.body, true); // isUpdate = true (mode edit)

  // Cek apakah buggy yang mau diedit ada di database, sekaligus ambil slotTersedia-nya saat ini
  const ada = await prisma.buggy.findUnique({
    where: { id },
    select: { id: true, slotTersedia: true },
  });
  if (!ada) throw new HttpError(404, `Buggy dengan id ${id} tidak ditemukan`);

  // Pastikan seluruh ID halte baru yang dikirim valid
  await pastikanHalteAda(prisma, d.halteIds);

  // Logika pengaman slot saat kapasitasMaks diubah:
  // - Jika client mengirim slotTersedia eksplisit, pakai nilai yang sudah lolos validasi (d.slotTersedia).
  // - Jika client TIDAK mengirim slotTersedia (misal cuma menurunkan kapasitasMaks dari 8 kursi menjadi 4 kursi,
  //   padahal slotTersedia lama masih 6), maka Math.min(6, 4) otomatis memangkas slotTersedia menjadi 4
  //   agar slotTersedia tidak pernah lebih besar dari kapasitasMaks baru!
  const slotFinal =
    req.body.slotTersedia !== undefined
      ? d.slotTersedia
      : Math.min(ada.slotTersedia, d.kapasitasMaks);

  // Jalankan update Buggy + perombakan RuteBuggy di dalam prisma.$transaction (transaksi atomik):
  // Supaya tidak pernah terjadi kondisi setengah-setengah (misal rute lama sudah terhapus tapi rute baru gagal dibuat)
  const data = await prisma.$transaction(async (tx) => {
    // Langkah 1: Update data utama di tabel Buggy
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

    // Langkah 2: Jika Frontend mengirim field `halteIds` (bisa berisi daftar rute baru, atau [] untuk mengosongkan rute):
    // Pola standar sinkronisasi Many-to-Many berurutan: hapus semua rute lama unit ini (deleteMany),
    // lalu masukkan ulang rute baru beserta urutanPemberhentian 1..N (createMany).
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

    // Langkah 3: Ambil hasil akhir buggy beserta ruteHalte terbaru untuk dikirim kembali ke Frontend
    return tx.buggy.findUnique({ where: { id }, include: INCLUDE_BUGGY });
  }, TX_OPTIONS);

  res.json({ message: 'Unit buggy berhasil diperbarui', data });
});

// ----------------------------------------------------------------------------
// 6. DELETE /api/buggy/:id -> Hapus unit buggy (dicegah jika sudah punya riwayat pemesanan)
// ----------------------------------------------------------------------------
const hapus = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);

  // Cari buggy sekaligus hitung jumlah pemesanan yang merujuk ke buggy ini
  const buggy = await prisma.buggy.findUnique({
    where: { id },
    include: {
      _count: { select: { pemesanan: true } },
    },
  });
  if (!buggy) throw new HttpError(404, `Buggy dengan id ${id} tidak ditemukan`);

  // PROTEKSI RIWAYAT: Jika buggy sudah pernah dipesan minimal 1 kali, tolak penghapusan dengan 409 Conflict!
  // Solusi bisnis yang benar adalah mengubah `statusAktif: false` (soft disable) agar data laporan historis tetap utuh.
  if (buggy._count.pemesanan > 0) {
    throw new HttpError(
      409,
      `Unit ${buggy.kodeUnit} tidak dapat dihapus karena masih memiliki ${buggy._count.pemesanan} riwayat pemesanan. Nonaktifkan status armada saja jika sudah tidak beroperasi.`
    );
  }

  // Jika belum pernah punya pemesanan sama sekali, aman dihapus.
  // Catatan: baris-baris di RuteBuggy milik buggy ini otomatis ikut terhapus oleh PostgreSQL karena `onDelete: Cascade` di schema.prisma.
  await prisma.buggy.delete({ where: { id } });
  res.json({ message: 'Unit buggy berhasil dihapus' });
});

// ----------------------------------------------------------------------------
// 7. PATCH /api/buggy/:id/slot -> Sopir mengubah sisa slot kursi secara cepat
//    (Misal ada penumpang naik langsung di halte tanpa aplikasi: delta -1, atau turun: delta +1)
// ----------------------------------------------------------------------------
const ubahSlot = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);

  // Ambil data buggy saat ini untuk mengetahui slotTersedia sekarang dan batas kapasitasMaks-nya
  const buggy = await prisma.buggy.findUnique({ where: { id } });
  if (!buggy) throw new HttpError(404, `Buggy dengan id ${id} tidak ditemukan`);

  // Mendukung 2 cara pengiriman dari Frontend:
  // Cara 1: Kirim `{ "delta": -1 }` (kurangi 1 kursi) atau `{ "delta": 1 }` (tambah 1 kursi)
  // Cara 2: Kirim `{ "slotTersedia": 3 }` (langsung set angka sisa kursi menjadi 3)
  let targetSlot;
  if (req.body.delta !== undefined) {
    const delta = Number(req.body.delta);
    if (!Number.isInteger(delta)) {
      throw new HttpError(400, 'delta harus berupa angka bulat');
    }
    targetSlot = buggy.slotTersedia + delta; // Hitung slot baru = slot sekarang + perubahan
  } else if (req.body.slotTersedia !== undefined) {
    targetSlot = Number(req.body.slotTersedia);
  } else {
    // Jika body kosong / tidak mengirim keduanya -> 400 Bad Request
    throw new HttpError(400, 'Kirimkan delta atau slotTersedia');
  }

  // Validasi batas fisik kursi: hasil akhir targetSlot WAJIB bilangan bulat antara 0 sampai kapasitasMaks
  // (Tidak boleh minus di bawah 0, dan tidak boleh melebihi kapasitas kursi mobil)
  if (!Number.isInteger(targetSlot) || targetSlot < 0 || targetSlot > buggy.kapasitasMaks) {
    throw new HttpError(
      400,
      `Slot tersedia harus antara 0 sampai ${buggy.kapasitasMaks} kursi.`
    );
  }

  // Simpan slotTersedia baru ke database dan kembalikan data buggy lengkap
  const data = await prisma.buggy.update({
    where: { id },
    data: { slotTersedia: targetSlot },
    include: INCLUDE_BUGGY,
  });

  res.json({ message: 'Slot kursi buggy berhasil diperbarui', data });
});

// Ekspor ketujuh fungsi handler untuk src/routes/buggy.routes.js dan alias /api/options/buggy di src/index.js
module.exports = { daftar, options, detail, buat, ubah, ubahSlot, hapus };
