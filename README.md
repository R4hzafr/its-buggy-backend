# 🚍 ITS Buggy Shuttle — Backend REST API

Sistem manajemen pemesanan kursi armada *buggy car* kampus, pemantauan kapasitas *real-time*, dan **Live Tracking Peta Kampus ITS Sukolilo** untuk **Proyek Akhir Pemrograman Web (ET234305 — Departemen Teknologi Informasi, Institut Teknologi Sepuluh Nopember)**.

🔗 **Repositori Terkait:**
- **Backend API (Node.js + Express + Prisma + Neon PostgreSQL):** [https://github.com/R4hzafr/kelompok-8_backend](https://github.com/R4hzafr/kelompok-8_backend)
- **Frontend Web (React + Vite + Tailwind CSS + Native Fetch API):** [https://github.com/R4hzafr/kelompok-8_frontend](https://github.com/R4hzafr/kelompok-8_frontend)

---

## Daftar Isi
1. [Analisis Proses Bisnis](#1-analisis-proses-bisnis)
2. [Rancangan Basis Data Relasional & ERD (6 Tabel)](#2-rancangan-basis-data-relasional--erd-6-tabel)
3. [Tiga Aturan Bisnis Backend & Transaksi Atomik (`prisma.$transaction`)](#3-tiga-aturan-bisnis-backend--transaksi-atomik-prismatransaction)
4. [Spesifikasi Endpoint REST API Express](#4-spesifikasi-endpoint-rest-api-express)
5. [Cara Instalasi & Menjalankan Backend di Lokal](#5-cara-instalasi--menjalankan-backend-di-lokal)
6. [Akun Login Pengujian (Penumpang & Sopir per Armada)](#6-akun-login-pengujian-penumpang--sopir-per-armada)
7. [Kontribusi Anggota Kelompok](#7-kontribusi-anggota-kelompok)
8. [Tangkapan Layar Aplikasi & Bukti 3 Skenario Pengujian Wajib](#8-tangkapan-layar-aplikasi--bukti-3-skenario-pengujian-wajib)

---

## 1. Analisis Proses Bisnis

### A. Pengguna Aplikasi
1. **Penumpang (Mahasiswa / Civitas Akademika ITS):**
   - Masuk menggunakan NRP mahasiswa (`5027251001` s.d. `5027251129`).
   - Memantau posisi langsung (*live tracking*) keempat armada Buggy di Peta Kampus ITS Sukolilo beserta sisa kursi (`slotTersedia`) tiap unit.
   - Mengajukan pemesanan kursi (*single* maupun rombongan dengan daftar detail penumpang) pada halte asal dan halte tujuan yang berada dalam koridor rute resmi armada Buggy pilihan.
   - Mengubah atau membatalkan pesanan miliknya selama masih berstatus `DIAJUKAN`.
2. **Sopir / Operator Armada Buggy:**
   - Masuk menggunakan akun khusus per armada (`merah`, `biru`, `hijau`, `kuning`) atau operator pusat (`sopir`).
   - Memverifikasi pesanan yang masuk pada armadanya (**Setujui** atau **Tolak** berdasarkan ketersediaan kursi), menyelesaikan pengantaran (**Selesai**) saat penumpang tiba di halte tujuan, memperbarui posisi pemberhentian halte di peta, serta menyesuaikan slot kursi aktual di lapangan (`+1` / `-1`), dan mengelola data master **Armada Buggy** beserta **Halte**.

### B. Permasalahan & Tujuan Sistem
- **Permasalahan:** Mobilitas civitas akademika di lingkungan Kampus ITS Sukolilo yang luas sering terkendala ketidakpastian posisi armada *buggy car* dan ketiadaan informasi sisa kursi kosong sebelum armada tiba di halte. Akibatnya terjadi penumpukan antrean di halte, potensi *overbooking* melebihi kapasitas fisik kendaraan, serta tidak adanya pencatatan riwayat okupansi armada.
- **Tujuan & Solusi:** Menyediakan sistem pemesanan kursi *shuttle buggy* terpusat berbasis web dengan validasi kuota kursi secara atomik di tingkat basis data, pembatasan halte sesuai koridor rute resmi tiap armada, rekapitulasi monitoring otomatis (*auto-refresh*), serta pelacakan posisi bus secara langsung di Peta Kampus ITS Sukolilo.

### C. Alur Proses Bisnis (4 Status & Percabangan Keputusan)

```mermaid
flowchart LR
    Start(["Penumpang Kirim Form"]) --> S1["DIAJUKAN"]
    S1 --> Cek{"Operator Verifikasi:<br/>slotTersedia >= jumlahKursi ?"}
    Cek -- "Ya (Slot Cukup)<br/>PATCH /setujui ($transaction:<br/>potong slot + catat LogTransaksi)" --> S2["DISETUJUI"]
    Cek -- "Tidak / Ditolak Operator<br/>PATCH /tolak ($transaction:<br/>slot tetap + catat LogTransaksi)" --> S3["DITOLAK (Final)"]
    Cek -- "Slot < jumlahKursi saat klik Setujui" --> Err["400 Bad Request + ROLLBACK<br/>(Status tetap DIAJUKAN)"]
    Err -.-> S1
    S2 -- "Penumpang Tiba di Halte Tujuan<br/>PATCH /selesai ($transaction:<br/>kembalikan slot + catat LogTransaksi)" --> S4["SELESAI (Final)"]
```

### D. Tabel Tindakan pada Setiap Status
Seluruh aturan status ditegakkan langsung oleh **Backend Express** (bukan sekadar disembunyikan di tombol UI):

| Status Saat Ini | Makna Bisnis | Tindakan yang Diizinkan | Tindakan yang Ditolak Backend | Efek ke `Buggy.slotTersedia` |
| :--- | :--- | :--- | :--- | :--- |
| **`DIAJUKAN`** | Pesanan baru masuk beserta daftar `DetailPenumpang`, menunggu verifikasi sopir | Lihat detail, Edit (`PUT`), Batalkan/Hapus (`DELETE`), **Setujui** (`PATCH /setujui`), **Tolak** (`PATCH /tolak`) | **Selesai** (`400 Bad Request`) | Belum memotong slot (`0`) |
| **`DISETUJUI`** | Kursi resmi dialokasikan untuk penumpang pada unit Buggy terkait | Lihat detail, **Selesai** (`PATCH /selesai`) | Edit (`400`), Hapus (`400`), Setujui ulang (`409 Conflict`), Tolak (`400`) | **Berkurang** `-jumlahKursi` secara atomik |
| **`DITOLAK`** | Pesanan ditolak oleh operator (status akhir/final) | Hanya lihat detail & riwayat `LogTransaksi` | Edit, Hapus, Setujui, Tolak ulang (`409 Conflict`), Selesai (`400`) | Tidak berubah (`0`) |
| **`SELESAI`** | Penumpang telah diantar sampai halte tujuan (status akhir/final) | Hanya lihat detail & riwayat `LogTransaksi` | Edit, Hapus, Setujui, Tolak, Selesai ulang (`409 Conflict`) | **Bertambah kembali** `+jumlahKursi` (maks `kapasitasMaks`) |

---

## 2. Rancangan Basis Data Relasional & ERD (6 Tabel)

Basis data menggunakan **PostgreSQL (Neon Serverless)** yang dikelola dengan **Prisma ORM** (`prisma/schema.prisma`) beserta *migration* terstruktur di `prisma/migrations/`.

### Diagram ERD Resmi Kelompok

<img width="1436" height="1574" alt="ERD_fp-pemweb" src="https://github.com/user-attachments/assets/ed4ed4f8-9745-4587-80ab-c085ab9f3536" />

### Penjelasan Struktur 6 Tabel & Relasi
1. **`Buggy`** *(Master Armada)*: Menyimpan `id`, `kodeUnit` (`UNIQUE`, mis. `B-01`), `namaBuggy`, `kapasitasMaks`, `slotTersedia`, `statusAktif`, `createdAt`, `updatedAt`.
2. **`Halte`** *(Master Titik Pemberhentian ITS)*: Menyimpan 14 halte resmi kampus (`kodeHalte` `UNIQUE`, `namaHalte`, `zona`, `createdAt`).
3. **`RuteBuggy`** *(Tabel Penghubung **Many-to-Many** `Buggy` ↔ `Halte`)*: Menghubungkan satu armada Buggy dengan banyak Halte dan sebaliknya, dilengkapi atribut `urutanPemberhentian` serta *composite constraint* `@@unique([buggyId, halteId])` dengan `onDelete: Cascade`.
4. **`Pemesanan`** *(Tabel Transaksi **Induk**)*: Menyimpan `buggyId`, `halteAsalId`, `halteTujuanId` (dua relasi bernama `HalteAsal` dan `HalteTujuan` ke tabel `Halte`), `namaPemesan`, `jumlahKursi`, `status` (enum 4 nilai: `DIAJUKAN`, `DISETUJUI`, `DITOLAK`, `SELESAI`), dan `catatan`.
5. **`DetailPenumpang`** *(Tabel Transaksi **Detail / Anak** — Relasi `1:N` dari `Pemesanan`)*: Menyimpan rincian tiap kursi penumpang (`pemesananId`, `namaPenumpang`, `nrp`) dengan `onDelete: Cascade` saat pesanan `DIAJUKAN` dihapus/diperbarui.
6. **`LogTransaksi`** *(Tabel Audit / Riwayat Transaksi — Relasi `1:N` dari `Pemesanan`)*: Mencatat setiap jejak mutasi status dan slot (`aksi`: `SETUJUI` / `TOLAK` / `SELESAI`, `perubahanSlot`, `sisaSlotAkhir`, `keterangan`, `createdAt`).

### Data Awal (`prisma/seed.js`) — 4 Koridor Resmi ITS
- **`B-01` Buggy Merah (6 kursi):** Masjid Manarul Ilmi → FTEIC (Sistem Informasi - Teknik Informatika) → FTI → Asrama Mahasiswa ITS
- **`B-02` Buggy Biru (6 kursi):** Pusat Robotika → FTSPK (Teknik Geomatika - PWK) → PENS → PPNS
- **`B-03` Buggy Hijau (8 kursi):** FTSPK (Teknik Geomatika - PWK) → Rektorat ITS → FSAD → GOR Pertamina ITS
- **`B-04` Buggy Kuning (4 kursi):** FTI → Medical Center / RS ITS → FTK → FTEIC (Sistem Informasi - Teknik Informatika) → FDKBD

---

## 3. Tiga Aturan Bisnis Backend & Transaksi Atomik (`prisma.$transaction`)

Seluruh logika krusial diimplementasikan di lapisan backend (`src/controllers/transaksi.controller.js`, `pemesanan.controller.js`, `buggy.controller.js`, dan `halte.controller.js`):

1. **Aturan Bisnis 1 — Pembatasan Perpindahan Status & Validasi Rute Koridor:**
   - Pesanan berstatus selain `DIAJUKAN` ditolak jika diubah (`PUT`) atau dihapus (`DELETE`).
   - Transisi `setujui` dan `tolak` wajib berawal dari `DIAJUKAN`; transisi `selesai` wajib berawal dari `DISETUJUI`.
   - Saat `POST /api/pemesanan`, backend memeriksa tabel `RuteBuggy` untuk memastikan baik `halteAsalId` maupun `halteTujuanId` benar-benar dilalui oleh `buggyId` yang dipilih dan bukan halte yang sama.
2. **Aturan Bisnis 2 — Pemeriksaan Batas Kuota Kursi terhadap Data Tersimpan (`slotTersedia`):**
   - Di dalam blok transaksi, backend membaca `slotTersedia` terbaru milik `Buggy` dari PostgreSQL. Jika `buggy.slotTersedia < pemesanan.jumlahKursi` (atau unit sedang nonaktif), backend melempar `HttpError(400, "Slot tidak cukup...")` sehingga perubahan status dibatalkan sepenuhnya.
3. **Aturan Bisnis 3 — Pencegahan Tindakan Ganda (*Idempotency / Concurrency Guard*) & Proteksi Integritas Master:**
   - Pengiriman aksi yang sama berulang kali (misal klik **Setujui** dua kali pada pesanan yang sudah `DISETUJUI`, atau dua request bersamaan/*race condition*) ditangkal menggunakan pengecekan status awal **dan** operasi atomik bersyarat `tx.pemesanan.updateMany({ where: { id, status: 'DIAJUKAN' }, ... })` serta `tx.buggy.updateMany({ where: { id: buggyId, slotTersedia: { gte: jumlahKursi } }, ... })`. Request duplikat langsung ditolak dengan kode **`409 Conflict`** tanpa memotong slot dua kali.
   - Master `Halte` dan `Buggy` yang sudah memiliki riwayat relasi di `RuteBuggy` atau `Pemesanan` dilindungi dari penghapusan (`400 Bad Request`) agar integritas referensial tetap terjaga.

### Operasi Basis Data Transaksional (`prisma.$transaction`)
Pada `PATCH /api/pemesanan/:id/setujui`, `tolak`, dan `selesai`, tiga tabel dimodifikasi dalam **satu unit transaksi atomik**:
1. Memperbarui status `Pemesanan` secara kondisional.
2. Mengurangi (`decrement`) atau mengembalikan (`increment`) `Buggy.slotTersedia`.
3. Menambahkan baris audit baru ke tabel `LogTransaksi` berisi `perubahanSlot` dan `sisaSlotAkhir`.

Apabila salah satu langkah gagal, PostgreSQL otomatis melakukan **`ROLLBACK`** penuh sehingga tidak pernah terjadi ketidaksinkronan antara status pesanan, sisa kursi Buggy, dan catatan log.

---

## 4. Spesifikasi Endpoint REST API Express

Base URL Lokal: `http://localhost:3000/api`

| Kategori | Method & Path | Deskripsi & Fitur Backend |
| :--- | :--- | :--- |
| **Health & Root** | `GET /` , `GET /api/health` | Pemeriksaan status server Express & konektivitas database Neon PostgreSQL |
| **Pemesanan (Induk–Detail)** | `GET /api/pemesanan` | Daftar pesanan dengan **`search`** (nama pemesan/penumpang/NRP/catatan), **`filter`** (`status`, `buggyId`), **`sort`** (`createdAt`, `jumlahKursi`, `namaPemesan`, `status` + `asc`/`desc`), dan **`pagination`** (`page`, `limit`, `totalPages`) |
| | `GET /api/pemesanan/:id` | Detail lengkap 1 pesanan beserta `buggy`, `halteAsal`, `halteTujuan`, `detailPenumpang[]`, dan `logTransaksi[]` |
| | `POST /api/pemesanan` | Membuat pesanan baru (`DIAJUKAN`) beserta array `detailPenumpang` sekaligus & validasi koridor `RuteBuggy` |
| | `PUT /api/pemesanan/:id` | Memperbarui data pesanan & `detailPenumpang` (hanya diizinkan saat status `DIAJUKAN`) |
| | `DELETE /api/pemesanan/:id` | Membatalkan/menghapus pesanan (hanya diizinkan saat status `DIAJUKAN`) |
| **Transaksi Status** | `PATCH /api/pemesanan/:id/setujui` | Transaksi `$transaction`: validasi `slotTersedia >= jumlahKursi`, ubah ke `DISETUJUI`, potong slot, catat `LogTransaksi` |
| | `PATCH /api/pemesanan/:id/tolak` | Transaksi `$transaction`: ubah `DIAJUKAN` → `DITOLAK` + catat alasan di `LogTransaksi` |
| | `PATCH /api/pemesanan/:id/selesai` | Transaksi `$transaction`: ubah `DISETUJUI` → `SELESAI`, kembalikan slot Buggy, catat `LogTransaksi` |
| **Armada Buggy & Rute (M:N)** | `GET /api/buggy` , `GET /api/buggy/:id` | Daftar/detail armada beserta daftar halte pemberhentian berurutan (`ruteHalte`) |
| | `POST /api/buggy` , `PUT /api/buggy/:id` | Tambah/ubah armada sekaligus menyinkronkan relasi Many-to-Many `RuteBuggy` dalam `$transaction` |
| | `PATCH /api/buggy/:id/slot` | Penyesuaian langsung sisa slot kursi oleh sopir di lapangan (`0 .. kapasitasMaks`) |
| | `DELETE /api/buggy/:id` | Hapus unit Buggy (dicegah jika sudah memiliki riwayat pemesanan) |
| **Master Halte** | `GET /api/halte` , `POST /api/halte` , `PUT /api/halte/:id` , `DELETE /api/halte/:id` | CRUD penuh 14 Halte Kampus ITS + proteksi cegah hapus halte yang terpakai di rute/pemesanan |
| **Dropdown Options** | `GET /api/options/buggy` | Sumber opsi dropdown unit Buggy aktif dari database (`?aktifOnly=true`) |
| | `GET /api/options/halte` | Sumber opsi dropdown Halte dari database, mendukung filter koridor rute (`?buggyId=1`) |
| **Dashboard Monitoring** | `GET /api/dashboard/summary` | Agregasi rekap lintas data menggunakan `prisma.pemesanan.groupBy({ by: ['status'] })`, status slot armada, & 8 `LogTransaksi` terbaru (`?buggyId=`) |
| **Live Campus Map Tracking** | `GET /api/tracking` | Telemetri posisi *real-time* (`x, y`, GPS `lat, lng`, halte saat ini, halte berikutnya, *progress* %, ETA detik, & okupansi kursi) tiap Buggy di Peta Kampus ITS (`?buggyId=`) |
| | `PATCH /api/tracking/:buggyId/advance` | Aksi sopir memajukan posisi unit Buggy ke titik halte berikutnya pada koridor rutenya |

---

## 5. Cara Instalasi & Menjalankan Backend di Lokal

### Prasyarat
- **Node.js** `>= 18.x` dan **npm**
- URL koneksi PostgreSQL (menggunakan **Neon Serverless PostgreSQL** atau PostgreSQL lokal)

### Langkah Menjalankan
```bash
# 1. Clone repositori backend
git clone https://github.com/R4hzafr/kelompok-8_backend.git
cd kelompok-8_backend

# 2. Instal seluruh dependensi
npm install

# 3. Salin file environment dan isi kredensial PostgreSQL (Neon)
cp .env.example .env
```

Isi file `.env` dengan format berikut:
```env
PORT=3000
DATABASE_URL="postgresql://<user>:<password>@<neon-pooler-host>/neondb?sslmode=require"
DIRECT_URL="postgresql://<user>:<password>@<neon-direct-host>/neondb?sslmode=require"
```

Lanjutkan migrasi, *seed* data awal, dan jalankan server:
```bash
# 4. Generate Prisma Client & terapkan migrasi skema 6 tabel
npx prisma generate
npx prisma migrate deploy

# 5. Isi data awal (14 Halte ITS, 4 Armada Buggy B-01..B-04 beserta Rute M:N)
npm run prisma:seed

# 6. Jalankan server development (otomatis berjalan di http://localhost:3000)
npm run dev

# (Opsional) Buka antarmuka tabel database visual melalui Prisma Studio
npm run prisma:studio
```

---

## 6. Akun Login Pengujian (Penumpang & Sopir per Armada)

| Peran Pengguna | Username / NRP | Password | Hak Akses & Cakupan Armada |
| :--- | :--- | :--- | :--- |
| **Mahasiswa / Penumpang** | `5027251001` s.d. `5027251129` *(contoh: `5027251048`)* | `12345678` | Melihat peta *live tracking* seluruh Buggy, membuat pesanan baru, dan memantau pesanan milik NRP sendiri |
| **Sopir Buggy Merah (`B-01`)** | `merah` | `12345678` | Memproses pesanan (`Setujui`/`Tolak`/`Selesai`), mengubah slot kursi, & memajukan halte khusus **Buggy Merah (`B-01`)** |
| **Sopir Buggy Biru (`B-02`)** | `biru` | `12345678` | Memproses pesanan, slot kursi, & pelacakan khusus **Buggy Biru (`B-02`)** |
| **Sopir Buggy Hijau (`B-03`)** | `hijau` | `12345678` | Memproses pesanan, slot kursi, & pelacakan khusus **Buggy Hijau (`B-03`)** |
| **Sopir Buggy Kuning (`B-04`)** | `kuning` | `12345678` | Memproses pesanan, slot kursi, & pelacakan khusus **Buggy Kuning (`B-04`)** |
| **Operator Pusat / Semua Armada** | `sopir` | `12345678` | Akses penuh memantau dan mengelola seluruh unit Buggy (`B-01` s.d. `B-04`) serta Master Buggy & Halte |

---

## 7. Kontribusi Anggota Kelompok

Proyek ini dikerjakan secara kolaboratif oleh 4 anggota dengan pembagian fokus **2 Frontend** dan **2 Backend**:

| Anggota | Nama / GitHub | Fokus & Repositori | Kontribusi Utama |
| :--- | :--- | :--- | :--- |
| **Orang 1** | **Azhari Rahma Putri** (`@azharirahmaputri-123`) | Frontend (`kelompok-8_frontend`) | Halaman Detail Pemesanan dengan parameter URL (`/pemesanan/:id`), komponen `LogTimeline`, `StatusBadge`, wrapper `Fetch API` (`src/services/api.js`), penanganan *error/rollback banner*, serta integrasi sesi peran Penumpang & Sopir. |
| **Orang 2** | **Airlangga** (`@airLANggA-pocket`) | Frontend (`kelompok-8_frontend`) | Halaman Daftar Pemesanan (*search, filter, sort, pagination*), komponen `PaginationBar`, Form Pemesanan Dinamis (`DetailPenumpang` & dropdown Halte sesuai rute Buggy), Portal Login, Dashboard & Peta Interaktif Kampus ITS (`ItsCampusMap.jsx`), serta halaman Master Buggy & Halte. |
| **Orang 3** | **Daffulhaq** (`5027251033`) | Backend (`kelompok-8_backend`) | Konfigurasi Neon PostgreSQL & Prisma ORM (skema 6 tabel & migrasi), skrip `seed.js`, CRUD Pemesanan Induk–Detail beserta query *search/filter/sort/pagination*, serta endpoint Transaksi Status atomik (`setujui`, `tolak`, `selesai`) dengan `prisma.$transaction` & 3 aturan bisnis. |
| **Orang 4** | **M. Faris Roisul Azhar** (`@R4hzafr`) | Backend (`kelompok-8_backend`) | CRUD Master Halte + proteksi relasi terpakai, CRUD Armada Buggy + sinkronisasi relasi Many-to-Many `RuteBuggy` & kontrol slot sopir (`PATCH /:id/slot`), Endpoint Dropdown Options (`/api/options/*`), Endpoint Agregasi Dashboard (`groupBy`), Endpoint Live Tracking Peta Kampus ITS (`/api/tracking`), perancangan ERD, & pengujian 3 skenario wajib. |

---

## 8. Tangkapan Layar Aplikasi & Bukti 3 Skenario Pengujian Wajib

### A. Portal Login Standar & Dashboard Monitoring Real-Time
![Portal Login ITS Buggy Shuttle](./docs/screenshots/01-login-portal.png)

![Dashboard Monitoring Real-Time](./docs/screenshots/02-dashboard-monitoring.png)

### B. Peta Interaktif Kampus ITS Sukolilo & Live Bus Tracking (`/api/tracking`)
Menampilkan 4 zona kampus, 14 titik Halte ITS, jalur warna keempat koridor Buggy, pergerakan langsung posisi unit `B-01` s.d. `B-04`, koordinat GPS, serta estimasi waktu tiba (ETA):

![Peta Live Tracking Kampus ITS Sukolilo](./docs/screenshots/03-peta-live-tracking-its.png)

### C. Bukti Skenario Uji 1 — Alur Berhasil (*Positive Case*)
- **Langkah Uji:** Penumpang memesan **3 kursi** pada **Buggy Kuning (`B-04`)** yang memiliki kapasitas `4` kursi. Sopir login dan menekan tombol **Setujui**.
- **Hasil Terverifikasi:** Transaksi `prisma.$transaction` berhasil mengubah status dari `DIAJUKAN` menjadi **`DISETUJUI`**, memotong `slotTersedia` Buggy Kuning dari **`4` menjadi `1 / 4`**, dan mencatat entri baru `SETUJUI (-3 slot, sisa akhir: 1)` pada tabel `LogTransaksi`. Saat tombol **Selesai** ditekan setelah pengantaran, status menjadi `SELESAI` dan slot kembali bertambah `+3`.

![Bukti Skenario Uji 1 Positive Case Disetujui](./docs/screenshots/04-uji-positive-disetujui.png)

### D. Bukti Skenario Uji 2 — Slot Tidak Mencukupi (*Negative Case & Automatic Rollback*) + Cegah Aksi Ganda (`409 Conflict`)
- **Langkah Uji:** Ketika sisa kursi **Buggy Kuning (`B-04`)** tinggal **`1` slot**, terdapat pesanan lain yang meminta **3 kursi** pada `B-04`. Sopir menekan tombol **Setujui**.
- **Hasil Terverifikasi:** Backend menolak permintaan dengan kode **`400 Bad Request`** dan membatalkan transaksi (*rollback*): muncul pesan jelas *"Aksi dibatalkan (rollback): Slot tidak cukup: Buggy B-04 hanya tersisa 1 slot, sedangkan pemesanan membutuhkan 3 kursi"*, status pesanan **tetap `DIAJUKAN`**, `slotTersedia` Buggy Kuning **tetap `1 / 4`** (tidak pernah minus), dan tidak ada log persetujuan palsu yang tersimpan. Percobaan klik `Setujui` ulang pada pesanan yang sudah `DISETUJUI` juga ditolak oleh backend dengan **`409 Conflict`**.

![Bukti Skenario Uji 2 Negative Case Rollback](./docs/screenshots/05-uji-negative-rollback.png)

### E. Bukti Skenario Uji 3 — Konsistensi Rekap Dashboard & Pengelolaan Relasi Many-to-Many (`RuteBuggy`)
- Angka rekapitulasi pada kartu **Dashboard Monitoring** (`TOTAL PEMESANAN`, `DIAJUKAN`, `DISETUJUI`, `DITOLAK`, `SELESAI`) dihitung langsung di server menggunakan `prisma.pemesanan.groupBy({ by: ['status'] })` sehingga selalu akurat mewakili keseluruhan data di PostgreSQL lintas halaman *pagination*, serta diperbarui otomatis secara berkala (*auto-refresh*).
- Pengelolaan Master Armada Buggy & urutan pemberhentian Halte (*Many-to-Many* `RuteBuggy`):

![Kelola Armada Buggy & Rute Halte Many-to-Many](./docs/screenshots/06-kelola-buggy-rute-mn.png)

---

Baca panduan alur cabang Git & Pull Request kelompok di [CONTRIBUTING.md](./CONTRIBUTING.md).
