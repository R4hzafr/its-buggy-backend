const express = require('express');
const { setujui, tolak, selesai } = require('../controllers/transaksi.controller');

const router = express.Router();

// Dipasang di /api/pemesanan (lihat src/index.js)
router.patch('/:id/setujui', setujui);
router.patch('/:id/tolak', tolak);
router.patch('/:id/selesai', selesai);

module.exports = router;