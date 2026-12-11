-- CreateEnum
CREATE TYPE "PrescriptionSuggestionType" AS ENUM ('PHRASE', 'DIAGNOSIS', 'TREATMENT', 'GENERAL_SUGGESTION', 'INVESTIGATION', 'INSTRUCTION');

-- AlterTable
ALTER TABLE "Prescription" ADD COLUMN     "consultationNotes" TEXT,
ADD COLUMN     "consultationType" TEXT,
ADD COLUMN     "diagnoses" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "followUpDays" INTEGER,
ADD COLUMN     "generalSuggestions" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "height" DECIMAL(5,2),
ADD COLUMN     "investigations" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "patientHistory" TEXT,
ADD COLUMN     "treatments" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "weight" DECIMAL(5,2);

-- AlterTable
ALTER TABLE "PrescriptionItem" ADD COLUMN     "medicineType" TEXT,
ADD COLUMN     "strengthUnit" TEXT;

-- CreateTable
CREATE TABLE "PrescriptionSuggestion" (
    "id" TEXT NOT NULL,
    "type" "PrescriptionSuggestionType" NOT NULL,
    "value" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PrescriptionSuggestion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PrescriptionSuggestion_type_active_idx" ON "PrescriptionSuggestion"("type", "active");

-- CreateIndex
CREATE UNIQUE INDEX "PrescriptionSuggestion_type_value_key" ON "PrescriptionSuggestion"("type", "value");

-- AddForeignKey
ALTER TABLE "PrescriptionSuggestion" ADD CONSTRAINT "PrescriptionSuggestion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
