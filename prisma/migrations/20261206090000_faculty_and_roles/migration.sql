-- Roles become student / admin / super_admin. Faculty credited on cases move out of
-- "users" into their own table (they never signed in). Existing data is carried over.

-- 1. Faculty table
CREATE TABLE "faculty" (
    "id" VARCHAR(60) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(254),
    "credentials" VARCHAR(160) NOT NULL DEFAULT '',
    "designation" VARCHAR(40),
    "founding" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "faculty_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "faculty_email_key" ON "faculty"("email");
CREATE INDEX "faculty_active_name_idx" ON "faculty"("active", "name");

-- 2. Copy educator records, and any other member credited on a case, into faculty
INSERT INTO "faculty" ("id", "name", "email", "credentials", "designation", "founding", "active", "created_at", "updated_at")
SELECT u."id", u."name", u."email", COALESCE(u."credentials", ''), u."designation",
       u."founding" AND u."designation" IS NOT NULL, u."status" = 'active', u."created_at", CURRENT_TIMESTAMP
FROM "users" u
WHERE u."role" = 'educator'
   OR u."id" IN (SELECT "contributor_id" FROM "cases" WHERE "contributor_id" IS NOT NULL
                 UNION SELECT "reviewer_id" FROM "cases" WHERE "reviewer_id" IS NOT NULL);

-- 3. Cases now reference faculty (same ids)
ALTER TABLE "cases" DROP CONSTRAINT "cases_contributor_id_fkey";
ALTER TABLE "cases" DROP CONSTRAINT "cases_reviewer_id_fkey";
ALTER TABLE "cases" ADD CONSTRAINT "cases_contributor_id_fkey" FOREIGN KEY ("contributor_id") REFERENCES "faculty"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cases" ADD CONSTRAINT "cases_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "faculty"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 4. Educator user records (no login) are no longer users
DELETE FROM "users" WHERE "role" = 'educator';

-- 5. Role enum without "educator"
CREATE TYPE "UserRole_new" AS ENUM ('student', 'admin', 'super_admin');
ALTER TABLE "users" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "users" ALTER COLUMN "role" TYPE "UserRole_new" USING ("role"::text::"UserRole_new");
ALTER TYPE "UserRole" RENAME TO "UserRole_old";
ALTER TYPE "UserRole_new" RENAME TO "UserRole";
DROP TYPE "UserRole_old";
ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'student';

-- 6. Attribution fields now live on faculty
ALTER TABLE "users" DROP COLUMN "credentials",
DROP COLUMN "designation",
DROP COLUMN "founding";
