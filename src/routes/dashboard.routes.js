// ============================================================================
// DEFINISI ROUTE DASHBOARD MONITORING (Prefix di src/index.js: /api/dashboard)
// File: src/routes/dashboard.routes.js
// ============================================================================

const express = require('express');
// Import handler agregasi ringkasan dashboard
const { summary } = require('../controllers/dashboard.controller');

const router = express.Router();

// GET /api/dashboard/summary (?buggyId= & ?nrp= opsional)
// Mengembalikan total pemesanan, rekap jumlah per 4 status (via groupBy), status kursi seluruh buggy, dan 5 log terbaru
router.get('/summary', summary);

module.exports = router;
