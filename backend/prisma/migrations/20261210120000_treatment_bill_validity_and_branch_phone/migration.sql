ALTER TABLE "Invoice"
ADD COLUMN "validUntil" TIMESTAMP(3),
ADD COLUMN "treatmentNonRefundable" BOOLEAN NOT NULL DEFAULT false;

UPDATE "Branch"
SET "phone" = '9823063063'
WHERE "name" = 'Nashik Road';
