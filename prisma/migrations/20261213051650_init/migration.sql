-- CreateEnum
CREATE TYPE "StatusPemesanan" AS ENUM ('DIAJUKAN', 'DISETUJUI', 'DITOLAK', 'SELESAI');

-- CreateTable
CREATE TABLE "Buggy" (
    "id" SERIAL NOT NULL,
    "kodeUnit" TEXT NOT NULL,
    "namaBuggy" TEXT NOT NULL,
    "kapasitasMaks" INTEGER NOT NULL,
    "slotTersedia" INTEGER NOT NULL,
    "statusAktif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Buggy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Halte" (
    "id" SERIAL NOT NULL,
    "kodeHalte" TEXT NOT NULL,
    "namaHalte" TEXT NOT NULL,
    "zona" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Halte_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RuteBuggy" (
    "id" SERIAL NOT NULL,
    "buggyId" INTEGER NOT NULL,
    "halteId" INTEGER NOT NULL,
    "urutanPemberhentian" INTEGER NOT NULL,

    CONSTRAINT "RuteBuggy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Pemesanan" (
    "id" SERIAL NOT NULL,
    "buggyId" INTEGER NOT NULL,
    "halteAsalId" INTEGER NOT NULL,
    "halteTujuanId" INTEGER NOT NULL,
    "namaPemesan" TEXT NOT NULL,
    "jumlahKursi" INTEGER NOT NULL,
    "status" "StatusPemesanan" NOT NULL DEFAULT 'DIAJUKAN',
    "catatan" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Pemesanan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DetailPenumpang" (
    "id" SERIAL NOT NULL,
    "pemesananId" INTEGER NOT NULL,
    "namaPenumpang" TEXT NOT NULL,
    "nrp" TEXT NOT NULL,

    CONSTRAINT "DetailPenumpang_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LogTransaksi" (
    "id" SERIAL NOT NULL,
    "pemesananId" INTEGER NOT NULL,
    "aksi" TEXT NOT NULL,
    "perubahanSlot" INTEGER NOT NULL,
    "sisaSlotAkhir" INTEGER NOT NULL,
    "keterangan" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LogTransaksi_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Buggy_kodeUnit_key" ON "Buggy"("kodeUnit");

-- CreateIndex
CREATE UNIQUE INDEX "Halte_kodeHalte_key" ON "Halte"("kodeHalte");

-- CreateIndex
CREATE UNIQUE INDEX "RuteBuggy_buggyId_halteId_key" ON "RuteBuggy"("buggyId", "halteId");

-- AddForeignKey
ALTER TABLE "RuteBuggy" ADD CONSTRAINT "RuteBuggy_buggyId_fkey" FOREIGN KEY ("buggyId") REFERENCES "Buggy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RuteBuggy" ADD CONSTRAINT "RuteBuggy_halteId_fkey" FOREIGN KEY ("halteId") REFERENCES "Halte"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Pemesanan" ADD CONSTRAINT "Pemesanan_buggyId_fkey" FOREIGN KEY ("buggyId") REFERENCES "Buggy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Pemesanan" ADD CONSTRAINT "Pemesanan_halteAsalId_fkey" FOREIGN KEY ("halteAsalId") REFERENCES "Halte"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Pemesanan" ADD CONSTRAINT "Pemesanan_halteTujuanId_fkey" FOREIGN KEY ("halteTujuanId") REFERENCES "Halte"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DetailPenumpang" ADD CONSTRAINT "DetailPenumpang_pemesananId_fkey" FOREIGN KEY ("pemesananId") REFERENCES "Pemesanan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LogTransaksi" ADD CONSTRAINT "LogTransaksi_pemesananId_fkey" FOREIGN KEY ("pemesananId") REFERENCES "Pemesanan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
