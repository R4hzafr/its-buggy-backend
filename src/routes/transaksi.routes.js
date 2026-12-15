// ============================================================================
// DEFINISI ROUTE TRANSAKSI PERUBAHAN STATUS (Prefix di src/index.js: /api/pemesanan)
// File: src/routes/transaksi.routes.js
// Memakai HTTP method PATCH karena hanya mengubah state/status pesanan (+ efek samping slot & log)
// ============================================================================

const express = require('express');
// Import ketiga handler transisi status atomik ($transaction) dari transaksi.controller.js
const { setujui, tolak, selesai } = require('../controllers/transaksi.controller');

const router = express.Router();

// PATCH /api/pemesanan/:id/setujui -> Ubah DIAJUKAN -> DISETUJUI, kurangi slotTersedia buggy, catat LogTransaksi
router.patch('/:id/setujui', setujui);

// PATCH /api/pemesanan/:id/tolak -> Ubah DIAJUKAN -> DITOLAK (slot buggy tetap), catat alasan ke LogTransaksi
router.patch('/:id/tolak', tolak);

// PATCH /api/pemesanan/:id/selesai -> Ubah DISETUJUI -> SELESAI, kembalikan slotTersedia buggy, catat LogTransaksi
router.patch('/:id/selesai', selesai);

module.exports = router;
