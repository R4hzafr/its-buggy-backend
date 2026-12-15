// ============================================================================
// DEFINISI ROUTE CRUD PEMESANAN & PENUMPANG (Prefix di src/index.js: /api/pemesanan)
// File: src/routes/pemesanan.routes.js
// Catatan: Untuk aksi perubahan status (/setujui, /tolak, /selesai) dipisah ke transaksi.routes.js
// ============================================================================

const express = require('express');
// Import kelima handler CRUD pemesanan dari pemesanan.controller.js
const { daftar, detail, buat, ubah, hapus } = require('../controllers/pemesanan.controller');

const router = express.Router();

// GET /api/pemesanan -> Ambil daftar pemesanan lengkap dengan fitur search, filter, sort, dan pagination
router.get('/', daftar);

// GET /api/pemesanan/:id -> Ambil detail 1 pemesanan beserta daftar penumpang (DetailPenumpang) & riwayat log (LogTransaksi)
router.get('/:id', detail);

// POST /api/pemesanan -> Buat pemesanan baru (simpan Induk Pemesanan + array DetailPenumpang + log awal AJUKAN sekaligus)
router.post('/', buat);

// PUT /api/pemesanan/:id -> Edit data pemesanan & daftar penumpang (HANYA diizinkan saat status masih DIAJUKAN)
router.put('/:id', ubah);

// DELETE /api/pemesanan/:id -> Hapus pemesanan (HANYA diizinkan saat status masih DIAJUKAN)
router.delete('/:id', hapus);

module.exports = router;
