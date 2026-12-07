# ITS Buggy Shuttle — Backend API

Backend REST API untuk Proyek Akhir Pemrograman Web (ET234305 — Departemen Teknologi Informasi ITS) menggunakan **Node.js, Express, Prisma ORM, dan PostgreSQL (Neon)**.

## 1. Analisis Singkat Proses Bisnis
* **Pengguna:** Penumpang (Mahasiswa/Dosen/Tendik) & Operator/Driver Buggy.
* **Alur 4 Status:** `DIAJUKAN` → (`DISETUJUI` → `SELESAI`) atau `DITOLAK`.
* **Transaksi Atomik (`prisma.$transaction`):** Saat disetujui, `slotTersedia` berkurang + status berubah + `LogTransaksi` tercatat; jika slot kurang, seluruh transaksi di-*rollback*. Saat penumpang turun (`SELESAI`), `slotTersedia` kembali bertambah.

## 2. ERD (Entity Relationship Diagram)
*(Orang 4: Masukkan gambar ERD di `docs/erd.png` dan tampilkan di sini)*

## 3. Cara Menjalankan di Lokal
```bash
npm install
cp .env.example .env
# Isi DATABASE_URL dan DIRECT_URL dari Neon di file .env
npx prisma migrate dev
npm run prisma:seed
npm run dev
```

## 4. Kontribusi Anggota Kelompok
| Anggota | Nama & NRP | Modul & Kontribusi Utama |
| :--- | :--- | :--- |
| Orang 1 | *(Isi Nama / NRP)* | Setup Neon/Prisma, Transaksi Status (`$transaction`), Detail Pemesanan |
| Orang 2 | *(Isi Nama / NRP)* | CRUD Pemesanan (Search, Filter, Sort, Pagination) & Form Induk-Detail |
| Orang 3 | *(Isi Nama / NRP)* | CRUD Master Buggy, Halte, Relasi `RuteBuggy` (M:N), & Endpoint Options |
| Orang 4 | *(Isi Nama / NRP)* | Dashboard Monitoring Auto-Refresh, Navbar/Router, ERD, & Bukti Pengujian |

## 5. Bukti 3 Skenario Pengujian
*(Orang 4: Sertakan tangkapan layar Skenario 1 Positive Case, Skenario 2 Negative Case/Rollback, & Skenario 3 Request Berulang + Akurasi Dashboard)*

---
Baca aturan Git & Pull Request kelompok di [CONTRIBUTING.md](./CONTRIBUTING.md).
