// ============================================================================
// SINGLETON KONEKSI PRISMA CLIENT KE DATABASE NEON POSTGRESQL
// File: src/lib/prisma.js
// ============================================================================

// Import class PrismaClient hasil generate dari `npx prisma generate` (berdasarkan prisma/schema.prisma)
const { PrismaClient } = require('@prisma/client');

// Kita HANYA membuat satu instance `new PrismaClient()` di sini (pola Singleton),
// lalu mengekspornya agar seluruh controller memakai 1 connection pool yang sama.
// Kenapa tidak buat `new PrismaClient()` di masing-masing controller?
// Karena setiap instance membuka pool koneksi sendiri, yang bisa menghabiskan batas koneksi
// dan memicu error "Too many connections" di database cloud Neon PostgreSQL.
const prisma = new PrismaClient();

module.exports = prisma;
