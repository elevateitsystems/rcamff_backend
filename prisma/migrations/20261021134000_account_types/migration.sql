-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('student', 'educator', 'healthcare_professional');

-- AlterTable
ALTER TABLE "users"
ADD COLUMN "account_type" "AccountType",
ADD COLUMN "field_of_study" TEXT,
ADD COLUMN "year_of_study" TEXT,
ADD COLUMN "institution" TEXT,
ADD COLUMN "educator_role" TEXT,
ADD COLUMN "profession" TEXT,
ADD COLUMN "workplace" TEXT,
ADD COLUMN "years_of_experience" TEXT,
ADD COLUMN "agreed_educational_disclaimer" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "agreed_terms" BOOLEAN NOT NULL DEFAULT false;
