-- Longer region names, e.g. "Paediatric Growth Plate" (23 characters). No data is changed.
ALTER TABLE "cases" ALTER COLUMN "region" SET DATA TYPE VARCHAR(40);
ALTER TABLE "reports" ALTER COLUMN "region" SET DATA TYPE VARCHAR(40);
