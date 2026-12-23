CREATE TABLE "BillingTreatment" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingTreatment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BillingTreatment_nameKey_key" ON "BillingTreatment"("nameKey");
