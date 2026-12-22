-- CreateTable
CREATE TABLE "MatPart" (
    "id" TEXT NOT NULL,
    "partNo" TEXT NOT NULL,
    "partKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "spec" TEXT NOT NULL DEFAULT '',
    "category" TEXT NOT NULL DEFAULT '',
    "unit" TEXT NOT NULL DEFAULT 'pcs',
    "manufacturer" TEXT NOT NULL DEFAULT '',
    "mpn" TEXT NOT NULL DEFAULT '',
    "refPrice" DECIMAL(14,4),
    "currency" TEXT NOT NULL DEFAULT 'TWD',
    "leadTimeDays" INTEGER,
    "moq" INTEGER,
    "defaultVendorId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MatPart_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MatVendor" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "code" TEXT,
    "name" TEXT NOT NULL,
    "taxId" TEXT NOT NULL DEFAULT '',
    "contact" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "paymentTerms" TEXT NOT NULL DEFAULT '',
    "currency" TEXT NOT NULL DEFAULT 'TWD',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MatVendor_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MatPart_partKey_key" ON "MatPart"("partKey");

-- CreateIndex
CREATE INDEX "MatPart_category_idx" ON "MatPart"("category");

-- CreateIndex
CREATE INDEX "MatPart_active_idx" ON "MatPart"("active");

-- CreateIndex
CREATE INDEX "MatPart_defaultVendorId_idx" ON "MatPart"("defaultVendorId");

-- CreateIndex
CREATE UNIQUE INDEX "MatVendor_number_key" ON "MatVendor"("number");

-- CreateIndex
CREATE UNIQUE INDEX "MatVendor_code_key" ON "MatVendor"("code");

-- CreateIndex
CREATE UNIQUE INDEX "MatVendor_name_key" ON "MatVendor"("name");

-- AddForeignKey
ALTER TABLE "MatPart" ADD CONSTRAINT "MatPart_defaultVendorId_fkey" FOREIGN KEY ("defaultVendorId") REFERENCES "MatVendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

