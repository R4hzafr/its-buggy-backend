const express = require('express');
const { daftar, detail, buat, ubah, hapus } = require('../controllers/pemesanan.controller');

const router = express.Router();

router.get('/', daftar);
router.get('/:id', detail);
router.post('/', buat);
router.put('/:id', ubah);
router.delete('/:id', hapus);

module.exports = router;
