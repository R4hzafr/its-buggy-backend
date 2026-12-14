const express = require('express');
const { daftar, options, detail, buat, ubah, hapus } = require('../controllers/buggy.controller');

const router = express.Router();

router.get('/', daftar);
router.get('/options', options);
router.get('/:id', detail);
router.post('/', buat);
router.put('/:id', ubah);
router.delete('/:id', hapus);

module.exports = router;
