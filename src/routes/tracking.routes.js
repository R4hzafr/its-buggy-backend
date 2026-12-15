const express = require('express');
const { liveMap, advanceStop } = require('../controllers/tracking.controller');

const router = express.Router();

// GET /api/tracking?buggyId= -> Data peta kampus ITS + koordinat halte + posisi live bus
router.get('/', liveMap);

// PATCH /api/tracking/:buggyId/advance -> Majukan posisi bus ke halte berikutnya
router.patch('/:buggyId/advance', advanceStop);

module.exports = router;
