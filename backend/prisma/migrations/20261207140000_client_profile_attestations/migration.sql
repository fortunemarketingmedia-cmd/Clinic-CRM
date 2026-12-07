CREATE TABLE "PatientIntakeAttestation" (
  "id" TEXT NOT NULL,
  "patientId" TEXT NOT NULL,
  "declaration" TEXT NOT NULL,
  "answers" JSONB NOT NULL,
  "signature" TEXT NOT NULL,
  "signedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PatientIntakeAttestation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PatientIntakeAttestation_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "PatientIntakeAttestation_patientId_signedAt_id_idx" ON "PatientIntakeAttestation"("patientId", "signedAt", "id");
