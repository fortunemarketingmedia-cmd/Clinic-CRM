CREATE TABLE "InvoiceNumberCounter" (
    "prefix" TEXT NOT NULL,
    "financialYear" INTEGER NOT NULL,
    "lastValue" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "InvoiceNumberCounter_pkey" PRIMARY KEY ("prefix","financialYear")
);
