// ============================================================================
// PINTU MASUK UTAMA APLIKASI BACKEND (ENTRY POINT)
// File: src/index.js
// Tugas utama file ini:
//   1. Memuat variabel environment (.env) seperti PORT dan DATABASE_URL Neon
//   2. Menginisialisasi server Express + memasang middleware global (CORS & JSON parser)
//   3. Menghubungkan semua prefix URL (/api/pemesanan, /api/buggy, /api/halte, /api/dashboard) ke file routes
//   4. Menangani URL yang salah (404 Not Found)
//   5. Menjadi Error Handler Terpusat untuk seluruh controller & error bawaan Prisma
// ============================================================================

// Membaca file .env di root folder dan memasukkannya ke process.env (wajib paling atas sebelum modul lain jalan)
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { HttpError } = require('./lib/httpError');

// Import seluruh router per modul fitur (dipisah per file agar rapi & mencegah merge conflict antar anggota)
const transaksiRoutes = require('./routes/transaksi.routes');
const pemesananRoutes = require('./routes/pemesanan.routes');
const buggyRoutes = require('./routes/buggy.routes');
const halteRoutes = require('./routes/halte.routes');
const dashboardRoutes = require('./routes/dashboard.routes');
const trackingRoutes = require('./routes/tracking.routes');

// Import langsung fungsi options dari buggy & halte controller untuk dipasang sebagai alias URL /api/options/*
const buggyController = require('./controllers/buggy.controller');
const halteController = require('./controllers/halte.controller');

// Inisialisasi aplikasi Express dan tentukan port server (ambil dari .env, atau default ke 3000)
const app = express();
const PORT = process.env.PORT || 3000;

// MIDDLEWARE GLOBAL:
app.use(cors()); // Mengizinkan Frontend (misal di localhost:5173 / domain Vercel) memanggil API Backend (localhost:3000) tanpa diblokir kebijakan CORS browser
app.use(express.json()); // Membaca & mem-parse body request berformat JSON dari Frontend lalu menaruhnya ke `req.body`

// Endpoint root & health check agar saat dibuka di browser tampil informasi API yang jelas
app.get('/', (req, res) => {
  res.json({
    service: 'ITS Buggy Shuttle REST API',
    status: 'online',
    docs: '/api',
    health: '/api/health',
  });
});

app.get('/api', (req, res) => {
  res.json({
    service: 'ITS Buggy Shuttle REST API',
    version: '1.0.0',
    endpoints: [
      'GET    /api/health',
      'GET    /api/dashboard/summary',
      'GET    /api/tracking',
      'PATCH  /api/tracking/:buggyId/advance',
      'GET    /api/pemesanan',
      'POST   /api/pemesanan',
      'PATCH  /api/pemesanan/:id/setujui',
      'PATCH  /api/pemesanan/:id/tolak',
      'PATCH  /api/pemesanan/:id/selesai',
      'GET    /api/buggy',
      'PATCH  /api/buggy/:id/slot',
      'GET    /api/halte',
      'GET    /api/options/buggy',
      'GET    /api/options/halte',
    ],
  });
});

// Endpoint pengecekan kesehatan server (Health Check) untuk memastikan server menyala dengan normal
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'its-buggy-backend' });
});

// PENDAFTARAN ROUTE UTAMA:
// Perhatikan transaksiRoutes dipasang pada prefix `/api/pemesanan` yang sama dengan pemesananRoutes,
// sehingga menangani PATCH /api/pemesanan/:id/setujui, /tolak, /selesai secara terpisah dari CRUD pemesanan.
app.use('/api/pemesanan', transaksiRoutes);
app.use('/api/pemesanan', pemesananRoutes);
app.use('/api/buggy', buggyRoutes);
app.use('/api/halte', halteRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/tracking', trackingRoutes);

// Alias endpoint dropdown agar tetap kompatibel baik jika Frontend memanggil `/api/buggy/options` maupun `/api/options/buggy`
app.get('/api/options/buggy', buggyController.options);
app.get('/api/options/halte', halteController.options);

// MIDDLEWARE 404 FALLBACK:
// Jika request tidak cocok dengan satu pun route di atas, jalankan handler ini dan kembalikan status 404 Not Found
app.use((req, res) => {
  res.status(404).json({ message: `Endpoint ${req.method} ${req.originalUrl} tidak ditemukan` });
});

// MIDDLEWARE ERROR HANDLER TERPUSAT (wajib memiliki 4 parameter: err, req, res, next di Express):
// Semua error yang dilempar (`throw new HttpError(...)`) atau error Prisma dari `asyncHandler` bermuara ke sini
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  // 1. Jika error sengaja dilempar oleh validasi/aturan bisnis kita memakai class HttpError (400, 404, 409)
  if (err instanceof HttpError) {
    // Kembalikan status HTTP sesuai err.status, pesan utama, serta detail array `errors` per field (jika ada)
    return res.status(err.status).json({ message: err.message, ...(err.errors && { errors: err.errors }) });
  }

  // 2. Jika Frontend mengirim format JSON yang rusak/tidak valid pada body request (gagal di express.json())
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Body request bukan JSON yang valid' });
  }

  // 3. Terjemahan otomatis kode error bawaan Prisma ORM menjadi status HTTP yang tepat:
  // P2025 = Record to update/delete not found -> 404 Not Found
  if (err.code === 'P2025') return res.status(404).json({ message: 'Data tidak ditemukan' });
  // P2003 = Foreign key constraint failed (ID relasi tidak ada atau data masih dirujuk tabel lain) -> 400 Bad Request
  if (err.code === 'P2003') return res.status(400).json({ message: 'Referensi data tidak valid atau data masih dipakai' });
  // P2002 = Unique constraint failed (misal kodeUnit Buggy atau kodeHalte sudah pernah dipakai) -> 409 Conflict
  if (err.code === 'P2002') return res.status(409).json({ message: 'Data duplikat (nilai unik sudah dipakai)' });

  // 4. Error tak terduga lainnya (bug server / koneksi database putus) -> cetak ke terminal & balas 500 Internal Server Error
  console.error(err);
  res.status(500).json({ message: 'Terjadi kesalahan pada server' });
});

// Jalankan server HTTP hanya jika file ini dieksekusi langsung (`node src/index.js` / `nodemon src/index.js`).
// Jika di-import oleh file test atau pengecekan modul (`require('./src/index.js')`), server tidak ikut membuka port.
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`ITS Buggy Backend running on http://localhost:${PORT}`);
  });
}

// Ekspor objek `app` agar mudah diuji (misalnya dengan Supertest atau deploy serverless)
module.exports = app;
