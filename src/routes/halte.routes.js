// ============================================================================
// DEFINISI ROUTE MASTER HALTE (Prefix di src/index.js: /api/halte)
// File: src/routes/halte.routes.js
// ============================================================================

const express = require('express');
// Import semua handler logika halte dari halte.controller.js
const { daftar, options, detail, buat, ubah, hapus } = require('../controllers/halte.controller');

// Buat instance router modular Express
const router = express.Router();

// GET /api/halte -> Ambil semua halte beserta jumlah pemakaiannya (_count)
router.get('/', daftar);

// GET /api/halte/options (?buggyId= opsional) -> Ambil daftar ringkas halte untuk dropdown form.
// PENTING: Route statis `/options` WAJIB ditaruh DI ATAS route dinamis `/:id`!
// Kalau urutannya terbalik, saat Frontend memanggil `/api/halte/options`, kata "options" akan
// ditangkap oleh `/:id` sebagai `req.params.id = "options"`, lalu `parseId("options")` gagal dan membalas error 400.
router.get('/options', options);

// GET /api/halte/:id -> Ambil detail 1 halte beserta daftar buggy yang melewatinya
router.get('/:id', detail);

// POST /api/halte -> Tambah data halte baru
router.post('/', buat);

// PUT /api/halte/:id -> Perbarui data halte berdasarkan ID
router.put('/:id', ubah);

// DELETE /api/halte/:id -> Hapus halte (akan ditolak 409 jika masih dipakai di rute atau pemesanan)
router.delete('/:id', hapus);

module.exports = router;
