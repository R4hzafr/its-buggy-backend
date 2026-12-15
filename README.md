# ITS Buggy Shuttle — Backend API

Backend REST API untuk **Proyek Akhir Pemrograman Web (ET234305 — Departemen Teknologi Informasi ITS)** menggunakan **Node.js, Express, Prisma ORM, dan PostgreSQL (Neon)**.

---

## 1. Analisis Singkat Proses Bisnis
* **Pengguna Aplikasi:**
  1. **Penumpang (Mahasiswa / Dosen / Tendik):** Mengajukan pemesanan kursi buggy car antar-halte kampus (bisa 1 orang atau rombongan).
  2. **Operator / Driver Buggy:** Memverifikasi pesanan masuk, menyetujui/menolak berdasarkan sisa kursi (`slotTersedia`), dan menyelesaikan pengantaran saat penumpang turun.
* **Masalah:** Penumpang di halte sering tidak mengetahui ketersediaan kursi kosong pada buggy car yang beroperasi, sehingga terjadi antrean menumpuk dan potensi *overbooking*.
* **Alur 4 Status & Percabangan Keputusan:**
  * `DIAJUKAN` → **`DISETUJUI`** *(jika `slotTersedia >= jumlahKursi`, kurangi slot & catat log dalam `prisma.$transaction`)* → **`SELESAI`** *(penumpang turun, kembalikan slot & catat log)*.
  * `DIAJUKAN` → **`DITOLAK`** *(jika slot penuh / tidak dapat dijemput; status akhir)*.
* **3 Aturan Bisnis di Backend:**
  1. **Batasi perpindahan status:** `DIAJUKAN` hanya bisa ke `DISETUJUI`/`DITOLAK`; `DISETUJUI` hanya bisa ke `SELESAI`; `DITOLAK` & `SELESAI` bersifat final.
  2. **Periksa batas data tersimpan:** Jika `slotTersedia < jumlahKursi`, aksi `Setujui` ditolak (`400 Bad Request`) dan seluruh transaksi di-*rollback*.
  3. **Cegah tindakan ganda:** Permintaan `Setujui` ulang pada pesanan `DISETUJUI` atau `Selesai` ulang pada pesanan `SELESAI` ditolak (`409 Conflict`).

---

## 2. ERD (Entity Relationship Diagram — 6 Tabel)

Menerapkan relasi **Induk–Detail** (`Pemesanan` → `DetailPenumpang`) dan relasi **Many-to-Many** (`Buggy` ↔ `Halte` melalui tabel penghubung `RuteBuggy`):

<img width="1436" height="1574" alt="ERD_fp-pemweb" src="https://github.com/user-attachments/assets/ed4ed4f8-9745-4587-80ab-c085ab9f3536" />


---

## 3. Daftar Endpoint API
* **Health:** `GET /api/health`
* **Pemesanan:**
  * `GET /api/pemesanan?search=&status=&buggyId=&sort=&order=&page=&limit=`
  * `GET /api/pemesanan/:id`
  * `POST /api/pemesanan` *(simpan Induk + array `detailPenumpang`)*
  * `PUT /api/pemesanan/:id` & `DELETE /api/pemesanan/:id` *(khusus status `DIAJUKAN`)*
* **Transaksi Status (`prisma.$transaction`):**
  * `PATCH /api/pemesanan/:id/setujui`
  * `PATCH /api/pemesanan/:id/tolak`
  * `PATCH /api/pemesanan/:id/selesai`
* **Master Buggy & Rute (M:N):** `GET`, `POST`, `PUT`, `DELETE /api/buggy` + `GET /api/buggy/options` & `/api/options/buggy`
* **Master Halte:** `GET`, `POST`, `PUT`, `DELETE /api/halte` + `GET /api/halte/options` & `/api/options/halte`
* **Dashboard Monitoring:** `GET /api/dashboard/summary?buggyId=`

---

## 4. Cara Menjalankan di Lokal
```bash
npm install
cp .env.example .env
# Isi DATABASE_URL dan DIRECT_URL dari Neon (https://neon.tech) di file .env
npx prisma generate
npx prisma migrate dev
npm run prisma:seed
npm run dev
```
Server berjalan di `http://localhost:3000`.

---

## 5. Kontribusi Anggota Kelompok
| Peran | Anggota | Repositori | Kontribusi Utama |
| :--- | :--- | :--- | :--- |
| **Orang 1** | *(Isi Nama / NRP)* | `its-buggy-frontend` | Halaman Detail Pemesanan (`/pemesanan/:id`), `LogTimeline`, `StatusBadge`, helper `api.js` |
| **Orang 2** | *(Isi Nama / NRP)* | `its-buggy-frontend` | Halaman Daftar Pemesanan (*search/filter/sort/pagination*), Form Pemesanan Dinamis, Dashboard Auto-Refresh, Kelola Buggy & Halte |
| **Orang 3** | *(Isi Nama / NRP)* | `its-buggy-backend` | Setup Neon DB, migrasi Prisma 6 tabel, `seed.js`, CRUD Pemesanan & query lengkap, Transaksi Status (`$transaction`) |
| **Orang 4** | *(Isi Nama / NRP)* | `its-buggy-backend` | CRUD Master Halte, CRUD Buggy + relasi `RuteBuggy` (M:N), Endpoint Options, Endpoint Dashboard Summary (`groupBy`), ERD & QA 3 Skenario Uji |

---

## 6. Bukti 3 Skenario Pengujian Wajib
Jalankan `npm run prisma:seed` sebelum menguji agar ID & sisa slot sesuai:
1. **Skenario 1 — Alur Berhasil (*Positive Case*):**
   * Setujui Pemesanan `#1` (Buggy `B-01`, sisa 4 kursi, pesan 2 kursi) → status berubah jadi `DISETUJUI`, `slotTersedia` berkurang `4 → 2`, dan tercatat di `LogTransaksi`.
   * Klik **Selesai** pada Pemesanan `#1` → status jadi `SELESAI`, `slotTersedia` kembali `2 → 4`.
2. **Skenario 2 — Slot Tidak Mencukupi (*Negative Case / Rollback*):**
   * Setujui Pemesanan `#2` pada `B-04` (kapasitas 4, pesan 3 kursi) → sisa slot `1`.
   * Coba klik **Setujui** pada Pemesanan `#3` pada `B-04` (pesan 3 kursi) → backend menolak (`400 Bad Request`) dan *rollback*: status `#3` tetap `DIAJUKAN` dan `slotTersedia` tetap `1`.
3. **Skenario 3 — Permintaan Berulang & Akurasi Dashboard:**
   * Kirim ulang `PATCH /api/pemesanan/4/setujui` (sudah `DISETUJUI`) → ditolak (`409 Conflict`) dan slot tidak berkurang dua kali.
   * Cocokkan angka kartu rekap di halaman **Dashboard** dengan seluruh data pada halaman **Daftar Pemesanan** lintas halaman pagination.

*(Tambahkan tangkapan layar hasil pengujian di folder `docs/screenshots/` sebelum demo minggu ke-16).*

---
Baca aturan Git & Pull Request kelompok di [CONTRIBUTING.md](./CONTRIBUTING.md).
