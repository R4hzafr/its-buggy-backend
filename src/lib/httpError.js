// ============================================================================
// UTILITAS CUSTOM HTTP ERROR & PEMBUNGKUS ASYNC CONTROLLER
// File: src/lib/httpError.js
// ============================================================================

// Custom class Error turunan dari Error bawaan JavaScript.
// Dipakai di semua controller untuk menghentikan proses dan melempar kode status HTTP tertentu:
//   - status : angka kode HTTP (misal 400 Bad Request, 404 Not Found, 409 Conflict)
//   - message: pesan penjelasan utama dalam Bahasa Indonesia
//   - errors : (opsional) array daftar error per kolom form, misal [{ field: 'nrp', message: '...' }]
class HttpError extends Error {
  constructor(status, message, errors) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.errors = errors;
  }
}

// Higher-Order Function pembungkus handler async Express (`async (req, res) => ...`).
// Di Express v4, jika fungsi `async` melempar error (Promise rejected) tanpa try/catch,
// Express tidak otomatis menangkapnya sehingga request bisa menggantung/crash.
// Dengan `asyncHandler`, setiap error otomatis ditangkap `.catch(next)` dan diteruskan ke
// Error Handler Terpusat di `src/index.js` — kode controller jadi jauh lebih bersih tanpa try/catch berulang!
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = { HttpError, asyncHandler };
