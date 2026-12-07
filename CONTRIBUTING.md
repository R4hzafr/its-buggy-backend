# Aturan Kerja Git & GitHub — Kelompok ITS Buggy Shuttle

Dokumen ini wajib diikuti oleh seluruh 4 anggota kelompok agar pengerjaan berjalan cepat, riwayat kontribusi tercatat adil, dan **tidak terjadi *merge conflict* atau kode tertimpa**.

---

## 1. Aturan Emas (Wajib Dipatuhi)
1. **DILARANG PUSH LANGSUNG KE BRANCH `main`.** Semua perubahan harus melalui branch fitur sendiri dan **Pull Request (PR)**.
2. **DILARANG COMMIT FILE `.env`.** Password database Neon bersifat rahasia. Cukup copy `.env.example` menjadi `.env` di laptop masing-masing (`.env` sudah masuk `.gitignore`).
3. **JANGAN UBAH FILE MILIK ANGGOTA LAIN** tanpa izin di grup chat. Kerjakan hanya file controller/route/halaman yang sudah ditetapkan pada Issue masing-masing.
4. **1 Issue = 1 Branch = 1 Pull Request.** Jangan mencampur 3 fitur berbeda dalam satu PR besar.

---

## 2. Konvensi Nama Branch
Gunakan awalan berikut agar rapi:
* `feat/<nama-fitur>` — untuk fitur baru (contoh: `feat/booking-crud-query`, `feat/dashboard-summary-api`)
* `fix/<nama-bug>` — untuk perbaikan error (contoh: `fix/rollback-slot-bug`)
* `chore/<nama-setup>` — untuk setup awal/konfigurasi (contoh: `chore/init-prisma-seed`)
* `docs/<nama-dokumen>` — untuk README/ERD/screenshot (contoh: `docs/readme-erd-testing`)

---

## 3. Format Pesan Commit
Gunakan pesan singkat, jelas, dan diawali tipe perubahan:
```text
feat: tambah endpoint GET pemesanan dengan filter dan pagination
fix: perbaiki validasi sisa slot saat konfirmasi pesanan
docs: tambah ERD dan screenshot skenario uji di README
```

---

## 4. Alur Kerja Harian (Langkah demi Langkah)

### A. Sebelum Mulai Ngoding (Selalu Ambil Update Terbaru)
```bash
git checkout main
git pull origin main
git checkout -b feat/nama-fitur-kamu
```

### B. Saat Selesai Ngoding & Mau Push
Cek dulu file apa saja yang berubah (pastikan `.env` TIDAK muncul!):
```bash
git status
git add .
git commit -m "feat: deskripsi singkat pekerjaanmu"
git push -u origin feat/nama-fitur-kamu
```

### C. Membuka Pull Request (PR) di GitHub
1. Buka repositori di GitHub → klik tombol **`Compare & pull request`**.
2. Pastikan arah merge adalah: **`base: main` ← `compare: feat/nama-fitur-kamu`**.
3. Isi template PR dan **WAJIB tulis `Closes #<nomor_issue>`** (misal `Closes #4`) supaya Issue otomatis tertutup saat di-merge.
4. Pilih **Orang 1 (Team Lead)** atau 1 teman lain pada kolom **`Reviewers`**, lalu klik **`Create pull request`**.
5. Kabari di grup chat supaya segera direview & di-merge ke `main`.

### D. Jika PR Sudah Di-merge, Bersihkan Branch & Ambil Update
```bash
git checkout main
git pull origin main
```

---

## 5. Cara Mengatasi Jika Ada Update di `main` Saat Kamu Masih Ngoding
Jika temanmu baru saja merge ke `main` dan kamu butuh kode terbarunya di branch-mu:
```bash
git checkout main
git pull origin main
git checkout feat/nama-fitur-kamu
git merge main
```
Jika ada konflik, selesaikan di VS Code (*Accept Current / Incoming / Both*), lalu `git add .` dan `git commit`.
