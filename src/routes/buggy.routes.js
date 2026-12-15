// ============================================================================
// DEFINISI ROUTE MASTER BUGGY & RUTE M:N (Prefix di src/index.js: /api/buggy)
// File: src/routes/buggy.routes.js
// ============================================================================

const express = require('express');
// Import ketujuh handler logika buggy dari buggy.controller.js
const { daftar, options, detail, buat, ubah, ubahSlot, hapus } = require('../controllers/buggy.controller');

const router = express.Router();

// GET /api/buggy -> Ambil seluruh armada buggy beserta urutan halte pada rutenya (RuteBuggy)
router.get('/', daftar);

// GET /api/buggy/options (?all=true opsional) -> Ambil pilihan buggy aktif untuk dropdown form.
// PENTING: Harus ditaruh SEBELUM `/:id` supaya kata "options" tidak terbaca sebagai parameter `:id`.
router.get('/options', options);

// GET /api/buggy/:id -> Ambil detail 1 unit buggy beserta rute haltenya
router.get('/:id', detail);

// POST /api/buggy -> Buat unit buggy baru + relasi Many-to-Many RuteBuggy
router.post('/', buat);

// PUT /api/buggy/:id -> Edit data buggy + sinkronisasi ulang urutan halte RuteBuggy
router.put('/:id', ubah);

// PATCH /api/buggy/:id/slot -> Endpoint cepat sopir untuk mengubah sisa kursi (`delta` +1/-1 atau `slotTersedia`)
// Memakai method PATCH karena hanya memodifikasi sebagian kolom (`slotTersedia`), bukan seluruh data buggy
router.patch('/:id/slot', ubahSlot);

// DELETE /api/buggy/:id -> Hapus unit buggy (ditolak 409 jika sudah punya riwayat pemesanan)
router.delete('/:id', hapus);

module.exports = router;
