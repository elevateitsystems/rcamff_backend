-- CreateEnum
CREATE TYPE "MarkingStatus" AS ENUM ('idle', 'running', 'failed');

-- CreateEnum
CREATE TYPE "AiRunKind" AS ENUM ('marking', 'coach');

-- CreateEnum
CREATE TYPE "AiRunStatus" AS ENUM ('ok', 'invalid', 'refused', 'timeout', 'error');

-- CreateEnum
CREATE TYPE "CoachRole" AS ENUM ('student', 'coach');

-- DropIndex
DROP INDEX "reports_user_id_client_key_key";

-- AlterTable
ALTER TABLE "exam_attempts" ADD COLUMN     "marking_started_at" TIMESTAMP(3),
ADD COLUMN     "marking_status" "MarkingStatus" NOT NULL DEFAULT 'idle';

-- AlterTable
ALTER TABLE "reports" ADD COLUMN     "draft_id" VARCHAR(40),
ADD COLUMN     "idempotency_key" VARCHAR(90);

-- client_key held "draft:<id>" or "key:<Idempotency-Key>": move both to their own columns, then drop it.
UPDATE "reports" SET "draft_id" = substr("client_key", 7) WHERE "client_key" LIKE 'draft:%';
UPDATE "reports" SET "idempotency_key" = substr("client_key", 5) WHERE "client_key" LIKE 'key:%';
ALTER TABLE "reports" DROP COLUMN "client_key";

-- CreateTable
CREATE TABLE "ai_runs" (
    "id" TEXT NOT NULL,
    "kind" "AiRunKind" NOT NULL,
    "user_id" TEXT NOT NULL,
    "case_id" VARCHAR(80) NOT NULL,
    "report_id" TEXT,
    "attempt_id" TEXT,
    "model" VARCHAR(80) NOT NULL,
    "prompt_version" VARCHAR(30) NOT NULL,
    "status" "AiRunStatus" NOT NULL,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cached_tokens" INTEGER NOT NULL DEFAULT 0,
    "latency_ms" INTEGER NOT NULL DEFAULT 0,
    "output" JSONB,
    "error" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coach_messages" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "case_id" VARCHAR(80) NOT NULL,
    "domain" VARCHAR(20) NOT NULL,
    "role" "CoachRole" NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "source" VARCHAR(10),
    "text" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coach_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_runs_created_at_idx" ON "ai_runs"("created_at");

-- CreateIndex
CREATE INDEX "ai_runs_user_id_created_at_idx" ON "ai_runs"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_runs_report_id_idx" ON "ai_runs"("report_id");

-- CreateIndex
CREATE INDEX "coach_messages_user_id_case_id_domain_created_at_idx" ON "coach_messages"("user_id", "case_id", "domain", "created_at");

-- CreateIndex
CREATE INDEX "coach_messages_created_at_idx" ON "coach_messages"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "reports_user_id_draft_id_key" ON "reports"("user_id", "draft_id");

-- CreateIndex
CREATE UNIQUE INDEX "reports_user_id_idempotency_key_key" ON "reports"("user_id", "idempotency_key");

-- AddForeignKey
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_messages" ADD CONSTRAINT "coach_messages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

