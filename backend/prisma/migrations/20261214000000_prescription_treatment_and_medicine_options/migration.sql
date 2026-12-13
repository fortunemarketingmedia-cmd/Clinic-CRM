ALTER TYPE "PrescriptionSuggestionType" ADD VALUE 'FREQUENCY';
ALTER TYPE "PrescriptionSuggestionType" ADD VALUE 'DURATION';

ALTER TABLE "Prescription" ADD COLUMN "suggestedTreatments" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
