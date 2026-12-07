CREATE TABLE "PatientTreatmentRemoval" (
  "patientId" TEXT NOT NULL,
  "treatmentName" TEXT NOT NULL,
  "removedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PatientTreatmentRemoval_pkey" PRIMARY KEY ("patientId", "treatmentName"),
  CONSTRAINT "PatientTreatmentRemoval_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
