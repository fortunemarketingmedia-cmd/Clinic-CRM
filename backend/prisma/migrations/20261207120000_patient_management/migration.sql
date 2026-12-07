ALTER TABLE "Patient"
  ADD COLUMN "dateOfBirth" DATE,
  ADD COLUMN "registrationRequestKey" TEXT,
  ADD COLUMN "registrationRequestDigest" TEXT,
  ADD COLUMN "registrationOverrides" JSONB;

CREATE UNIQUE INDEX "Patient_registrationRequestKey_key" ON "Patient"("registrationRequestKey");

ALTER TABLE "ProcedureSession" ADD COLUMN "treatmentAreas" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE TABLE "PatientNote" (
  "id" TEXT NOT NULL,
  "patientId" TEXT NOT NULL,
  "authorId" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PatientNote_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PatientNote_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PatientNote_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "PatientNote_patientId_createdAt_id_idx" ON "PatientNote"("patientId", "createdAt", "id");

-- Recover dates from existing intake submissions, skipping malformed calendar dates.
WITH candidates AS (
  SELECT s."patientId", s."submittedAt", s."id", s."values"->>'dateOfBirth' AS raw
  FROM "FormSubmission" s JOIN "FormTemplate" t ON t."id" = s."templateId"
  WHERE t."type" = 'PATIENT_REGISTRATION'
), dates AS (
  SELECT *, CASE WHEN raw ~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
    THEN make_date(left(raw, 4)::integer, substring(raw, 6, 2)::integer, 1) + (right(raw, 2)::integer - 1)
    END AS dob
  FROM candidates
), latest AS (
  SELECT DISTINCT ON ("patientId") "patientId", dob
  FROM dates WHERE to_char(dob, 'YYYY-MM-DD') = raw AND dob <= CURRENT_DATE
  ORDER BY "patientId", "submittedAt" DESC, "id" DESC
)
UPDATE "Patient" p SET "dateOfBirth" = latest.dob FROM latest WHERE p."id" = latest."patientId";
