// Error terkontrol: dilempar dari controller, ditangkap oleh error handler di src/index.js.
class HttpError extends Error {
  constructor(status, message, errors) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.errors = errors; // opsional: daftar detail validasi
  }
}

// Bungkus handler async agar error otomatis diteruskan ke error handler Express 4.
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = { HttpError, asyncHandler };
