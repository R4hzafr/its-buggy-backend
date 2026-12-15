// ============================================================================
// CONTROLLER LIVE TRACKING PETA KAMPUS ITS SUKOLILO
// File: src/controllers/tracking.controller.js
// Menyediakan koordinat peta kampus ITS (x, y & lat, lng) untuk seluruh halte
// serta posisi bus buggy yang bergerak sinkron secara real-time di sepanjang rute.
// ============================================================================

const prisma = require('../lib/prisma');
const { HttpError, asyncHandler } = require('../lib/httpError');

const SEGMENT_DURATION_SEC = 60; // durasi tempuh antar-halte (detik)

// Koordinat tata letak Kampus ITS Sukolilo (kanvas peta 1000 x 600 + GPS asli)
const ITS_HALTE_COORDS = {
  GOR:   { x: 175, y: 155, lat: -7.2775, lng: 112.7918, labelSingkat: 'GOR Pertamina' },
  FSAD:  { x: 305, y: 195, lat: -7.2794, lng: 112.7939, labelSingkat: 'FSAD' },
  REK:   { x: 430, y: 245, lat: -7.2816, lng: 112.7952, labelSingkat: 'Rektorat ITS' },
  FTSPK: { x: 335, y: 345, lat: -7.2842, lng: 112.7941, labelSingkat: 'FTSPK' },
  MSJ:   { x: 485, y: 350, lat: -7.2846, lng: 112.7960, labelSingkat: 'Manarul Ilmi' },
  FTI:   { x: 545, y: 235, lat: -7.2809, lng: 112.7969, labelSingkat: 'FTI' },
  FTK:   { x: 640, y: 165, lat: -7.2784, lng: 112.7982, labelSingkat: 'FTK' },
  FTEIC: { x: 685, y: 280, lat: -7.2823, lng: 112.7988, labelSingkat: 'FTEIC (SI - IF)' },
  ROB:   { x: 625, y: 390, lat: -7.2856, lng: 112.7978, labelSingkat: 'Gedung Robotika' },
  PENS:  { x: 790, y: 380, lat: -7.2759, lng: 112.7999, labelSingkat: 'PENS' },
  PPNS:  { x: 870, y: 300, lat: -7.2772, lng: 112.8010, labelSingkat: 'PPNS' },
  ASR:   { x: 845, y: 180, lat: -7.2798, lng: 112.8007, labelSingkat: 'Asrama ITS' },
  RS:    { x: 225, y: 465, lat: -7.2881, lng: 112.7925, labelSingkat: 'RS Universitas Airlangga / RS ITS' },
  FDKBD: { x: 520, y: 485, lat: -7.2886, lng: 112.7965, labelSingkat: 'FDKBD' },
};

const COLOR_BY_KODE = {
  'B-01': '#E11D48', // Merah
  'B-02': '#2563EB', // Biru
  'B-03': '#059669', // Hijau
  'B-04': '#D97706', // Kuning
};

// Penyimpanan offset manual sopir di memori server agar saat sopir klik "Lanjut Halte",
// posisi bus di peta semua penumpang ikut berpindah secara sinkron.
const manualStepOffset = new Map();
const manualResetAtMs = new Map();

function fallbackCoord(id, kodeHalte) {
  if (ITS_HALTE_COORDS[kodeHalte]) return ITS_HALTE_COORDS[kodeHalte];
  const angle = ((id * 53) % 360) * (Math.PI / 180);
  return {
    x: Math.round(500 + Math.cos(angle) * 260),
    y: Math.round(300 + Math.sin(angle) * 170),
    lat: -7.282 + Math.sin(angle) * 0.004,
    lng: 112.796 + Math.cos(angle) * 0.004,
    labelSingkat: kodeHalte,
  };
}

function parseOptionalId(raw, label = 'ID') {
  if (raw === undefined || raw === '') return null;
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(400, `${label} harus berupa angka bulat positif`);
  }
  return id;
}

function computeBusTelemetry(buggy, indexOrder, nowMs) {
  const orderedStops = (buggy.ruteHalte || []).map((r) => {
    const coord = fallbackCoord(r.halte.id, r.halte.kodeHalte);
    return {
      id: r.halte.id,
      kodeHalte: r.halte.kodeHalte,
      namaHalte: r.halte.namaHalte,
      zona: r.halte.zona,
      urutan: r.urutanPemberhentian,
      x: coord.x,
      y: coord.y,
      lat: coord.lat,
      lng: coord.lng,
    };
  });

  const color = COLOR_BY_KODE[buggy.kodeUnit] || '#C8102E';

  if (orderedStops.length === 0) {
    return {
      id: buggy.id,
      kodeUnit: buggy.kodeUnit,
      namaBuggy: buggy.namaBuggy,
      color,
      kapasitasMaks: buggy.kapasitasMaks,
      slotTersedia: buggy.slotTersedia,
      terisi: Math.max(0, buggy.kapasitasMaks - buggy.slotTersedia),
      statusAktif: buggy.statusAktif,
      currentStop: null,
      nextStop: null,
      progress: 0,
      etaSeconds: 0,
      position: { x: 500, y: 300, lat: -7.282, lng: 112.796 },
      routeStops: [],
    };
  }

  if (orderedStops.length === 1 || !buggy.statusAktif) {
    const only = orderedStops[0];
    return {
      id: buggy.id,
      kodeUnit: buggy.kodeUnit,
      namaBuggy: buggy.namaBuggy,
      color,
      kapasitasMaks: buggy.kapasitasMaks,
      slotTersedia: buggy.slotTersedia,
      terisi: Math.max(0, buggy.kapasitasMaks - buggy.slotTersedia),
      statusAktif: buggy.statusAktif,
      currentStop: only,
      nextStop: only,
      progress: 0,
      etaSeconds: 0,
      position: { x: only.x, y: only.y, lat: only.lat, lng: only.lng },
      routeStops: orderedStops,
    };
  }

  // Loop bolak-balik / melingkar di sepanjang rute halte buggy tersebut
  const totalStops = orderedStops.length;
  const baseAnchor = manualResetAtMs.get(buggy.id) ?? 0;
  const elapsedSec = baseAnchor > 0
    ? (nowMs - baseAnchor) / 1000
    : nowMs / 1000 + indexOrder * 19;

  const autoSegments = Math.floor(elapsedSec / SEGMENT_DURATION_SEC);
  const segProgress = (elapsedSec % SEGMENT_DURATION_SEC) / SEGMENT_DURATION_SEC;
  const offset = manualStepOffset.get(buggy.id) || 0;

  const currentIdx = (autoSegments + offset) % totalStops;
  const nextIdx = (currentIdx + 1) % totalStops;
  const from = orderedStops[currentIdx];
  const to = orderedStops[nextIdx];

  const x = Number((from.x + (to.x - from.x) * segProgress).toFixed(1));
  const y = Number((from.y + (to.y - from.y) * segProgress).toFixed(1));
  const lat = Number((from.lat + (to.lat - from.lat) * segProgress).toFixed(6));
  const lng = Number((from.lng + (to.lng - from.lng) * segProgress).toFixed(6));
  const etaSeconds = Math.max(1, Math.round((1 - segProgress) * SEGMENT_DURATION_SEC));

  return {
    id: buggy.id,
    kodeUnit: buggy.kodeUnit,
    namaBuggy: buggy.namaBuggy,
    color,
    kapasitasMaks: buggy.kapasitasMaks,
    slotTersedia: buggy.slotTersedia,
    terisi: Math.max(0, buggy.kapasitasMaks - buggy.slotTersedia),
    statusAktif: buggy.statusAktif,
    currentStopIndex: currentIdx,
    nextStopIndex: nextIdx,
    currentStop: from,
    nextStop: to,
    progress: Number(segProgress.toFixed(3)),
    etaSeconds,
    position: { x, y, lat, lng },
    routeStops: orderedStops,
  };
}

// GET /api/tracking?buggyId=
const liveMap = asyncHandler(async (req, res) => {
  const buggyId = parseOptionalId(req.query.buggyId, 'buggyId');
  const whereBuggy = buggyId ? { id: buggyId } : {};

  const [allHalte, buggies] = await prisma.$transaction([
    prisma.halte.findMany({
      orderBy: { id: 'asc' },
      include: { _count: { select: { ruteBuggy: true } } },
    }),
    prisma.buggy.findMany({
      where: whereBuggy,
      orderBy: { kodeUnit: 'asc' },
      include: {
        ruteHalte: {
          orderBy: { urutanPemberhentian: 'asc' },
          include: { halte: true },
        },
      },
    }),
  ]);

  const nowMs = Date.now();
  const haltePoints = allHalte.map((h) => {
    const c = fallbackCoord(h.id, h.kodeHalte);
    return {
      id: h.id,
      kodeHalte: h.kodeHalte,
      namaHalte: h.namaHalte,
      zona: h.zona,
      jumlahRute: h._count.ruteBuggy,
      x: c.x,
      y: c.y,
      lat: c.lat,
      lng: c.lng,
    };
  });

  const buses = buggies.map((b, idx) => computeBusTelemetry(b, idx, nowMs));

  res.json({
    data: {
      campus: {
        name: 'Kampus ITS Sukolilo Surabaya',
        width: 1000,
        height: 600,
        segmentDurationSec: SEGMENT_DURATION_SEC,
      },
      halte: haltePoints,
      buses,
      serverTime: new Date(nowMs).toISOString(),
    },
  });
});

// PATCH /api/tracking/:buggyId/advance -> Sopir memajukan posisi buggy ke halte berikutnya
const advanceStop = asyncHandler(async (req, res) => {
  const buggyId = parseOptionalId(req.params.buggyId, 'buggyId');
  if (!buggyId) throw new HttpError(400, 'buggyId wajib diisi');

  const buggy = await prisma.buggy.findUnique({
    where: { id: buggyId },
    include: {
      ruteHalte: {
        orderBy: { urutanPemberhentian: 'asc' },
        include: { halte: true },
      },
    },
  });
  if (!buggy) throw new HttpError(404, `Buggy dengan id ${buggyId} tidak ditemukan`);

  const nowMs = Date.now();
  // Hitung index halte saat ini sebelum di-reset anchor waktunya
  const currentTelemetry = computeBusTelemetry(buggy, 0, nowMs);
  const nextIndex = ((currentTelemetry.currentStopIndex || 0) + 1) % Math.max(1, buggy.ruteHalte.length);

  manualStepOffset.set(buggyId, nextIndex);
  manualResetAtMs.set(buggyId, nowMs);

  const updated = computeBusTelemetry(buggy, 0, nowMs);
  res.json({
    message: `${buggy.namaBuggy} berpindah ke halte ${updated.currentStop?.namaHalte || '-'}`,
    data: updated,
  });
});

module.exports = { liveMap, advanceStop };
