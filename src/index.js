require('dotenv').config();
const express = require('express');
const cors = require('cors');

const transaksiRoutes = require('./routes/transaksi.routes'); // Orang 1
const pemesananRoutes = require('./routes/pemesanan.routes'); // Orang 2
const buggyRoutes = require('./routes/buggy.routes');         // Orang 3
const halteRoutes = require('./routes/halte.routes');         // Orang 3
const dashboardRoutes = require('./routes/dashboard.routes'); // Orang 4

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

app.listen(PORT, () => {
  console.log(`ITS Buggy Backend running on http://localhost:${PORT}`);
});
