-- Roles stored in users.type are now:
--   super_admin | admin | student | educator | healthcare_professional

-- New default role
ALTER TABLE "users" ALTER COLUMN "type" SET DEFAULT 'student';

-- Old system admin type -> super_admin
UPDATE "users" SET "type" = 'super_admin' WHERE "type" = 'su_admin';

-- App users: role mirrors account_type when it is set
UPDATE "users"
SET "type" = "account_type"::text
WHERE "account_type" IS NOT NULL
  AND ("type" IS NULL OR "type" NOT IN ('super_admin', 'admin'));

-- Any remaining legacy/unknown types (e.g. 'user', 'vendor', NULL) -> student
UPDATE "users"
SET "type" = 'student', "account_type" = COALESCE("account_type", 'student')
WHERE "type" IS NULL
   OR "type" NOT IN ('super_admin', 'admin', 'student', 'educator', 'healthcare_professional');

-- Keep the (seeded) roles table names in sync
UPDATE "roles" SET "name" = 'super_admin' WHERE "name" = 'su_admin';
