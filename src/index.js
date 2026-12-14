require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { HttpError } = require('./lib/httpError');

const transaksiRoutes = require('./routes/transaksi.routes');
const pemesananRoutes = require('./routes/pemesanan.routes');
const buggyRoutes = require('./routes/buggy.routes');
const halteRoutes = require('./routes/halte.routes');
const dashboardRoutes = require('./routes/dashboard.routes');
const buggyController = require('./controllers/buggy.controller');
const halteController = require('./controllers/halte.controller');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'its-buggy-backend' });
});

// Pembagian route terpisah agar tidak terjadi merge conflict
app.use('/api/pemesanan', transaksiRoutes);
app.use('/api/pemesanan', pemesananRoutes);
app.use('/api/buggy', buggyRoutes);
app.use('/api/halte', halteRoutes);
app.use('/api/dashboard', dashboardRoutes);

// Alias endpoint dropdown agar kompatibel dengan pemanggilan Frontend (/api/options/*)
app.get('/api/options/buggy', buggyController.options);
app.get('/api/options/halte', halteController.options);

// 404 untuk endpoint yang tidak dikenal
app.use((req, res) => {
  res.status(404).json({ message: `Endpoint ${req.method} ${req.originalUrl} tidak ditemukan` });
});

// Error handler terpusat (HttpError dari controller + error umum Prisma)
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ message: err.message, ...(err.errors && { errors: err.errors }) });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Body request bukan JSON yang valid' });
  }
  if (err.code === 'P2025') return res.status(404).json({ message: 'Data tidak ditemukan' });
  if (err.code === 'P2003') return res.status(400).json({ message: 'Referensi data tidak valid atau data masih dipakai' });
  if (err.code === 'P2002') return res.status(409).json({ message: 'Data duplikat (nilai unik sudah dipakai)' });

  console.error(err);
  res.status(500).json({ message: 'Terjadi kesalahan pada server' });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`ITS Buggy Backend running on http://localhost:${PORT}`);
  });
}

module.exports = app;
