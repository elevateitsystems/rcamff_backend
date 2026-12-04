-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('pending', 'paid', 'failed', 'canceled', 'refunded');

-- CreateEnum
CREATE TYPE "PaymentItemType" AS ENUM ('plan', 'product');

-- CreateEnum
CREATE TYPE "TokenSource" AS ENUM ('plan', 'top_up', 'exam_elite', 'referral', 'admin');

-- CreateEnum
CREATE TYPE "ContentStatus" AS ENUM ('published', 'draft');

-- CreateEnum
CREATE TYPE "AttemptStatus" AS ENUM ('active', 'submitted');

-- CreateEnum
CREATE TYPE "SavedKind" AS ENUM ('article', 'glossary');

-- CreateEnum
CREATE TYPE "LearningKind" AS ENUM ('article', 'glossary', 'toolkit');

-- CreateEnum
CREATE TYPE "ReferralStatus" AS ENUM ('invited', 'joined');

-- CreateTable
CREATE TABLE "plans" (
    "id" "PlanId" NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "price_aud" DECIMAL(10,2) NOT NULL,
    "duration_days" INTEGER,
    "examiner_attempts" INTEGER NOT NULL,
    "full_library" BOOLEAN NOT NULL,
    "summary" VARCHAR(500) NOT NULL,
    "features" TEXT[],
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by_id" TEXT,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" VARCHAR(20) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "price_aud" DECIMAL(10,2) NOT NULL,
    "tokens" INTEGER NOT NULL,
    "description" VARCHAR(300) NOT NULL,
    "expires" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by_id" TEXT,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" TEXT NOT NULL,
    "receipt_no" SERIAL NOT NULL,
    "user_id" TEXT NOT NULL,
    "item_type" "PaymentItemType" NOT NULL,
    "item_id" VARCHAR(20) NOT NULL,
    "item" VARCHAR(120) NOT NULL,
    "amount_aud" DECIMAL(10,2) NOT NULL,
    "tokens" INTEGER NOT NULL DEFAULT 0,
    "plan_days" INTEGER,
    "status" "PaymentStatus" NOT NULL DEFAULT 'pending',
    "stripe_session_id" TEXT,
    "stripe_payment_intent_id" TEXT,
    "paid_at" TIMESTAMP(3),
    "refunded_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "token_grants" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "source" "TokenSource" NOT NULL,
    "amount" INTEGER NOT NULL,
    "label" VARCHAR(160) NOT NULL,
    "payment_id" TEXT,
    "referral_id" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "token_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cases" (
    "id" VARCHAR(80) NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "subtitle" VARCHAR(200) NOT NULL,
    "region" VARCHAR(20) NOT NULL,
    "modality" VARCHAR(20) NOT NULL DEFAULT 'X-Ray',
    "examination" VARCHAR(300) NOT NULL DEFAULT '',
    "pathology" VARCHAR(300) NOT NULL DEFAULT '',
    "difficulty" VARCHAR(20) NOT NULL,
    "case_type" VARCHAR(10) NOT NULL,
    "views" JSONB NOT NULL,
    "access" VARCHAR(10) NOT NULL,
    "modes" "ReportMode"[],
    "exam_minutes" INTEGER NOT NULL,
    "average_completion_minutes" INTEGER NOT NULL,
    "target_professions" TEXT[],
    "presenting_question" TEXT NOT NULL,
    "reporting_task" TEXT NOT NULL DEFAULT '',
    "learning_objectives" TEXT[],
    "patient" JSONB NOT NULL,
    "gold_standard" JSONB NOT NULL,
    "rubric" JSONB NOT NULL,
    "accepted_terminology" TEXT[],
    "coach_hints" JSONB NOT NULL,
    "related_articles" TEXT[],
    "why_it_matters" JSONB NOT NULL,
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "contributor_id" TEXT,
    "reviewer_id" TEXT,
    "status" "ContentStatus" NOT NULL DEFAULT 'published',
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by_id" TEXT,

    CONSTRAINT "cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kb_articles" (
    "id" TEXT NOT NULL,
    "kb_id" VARCHAR(30) NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "card_title" VARCHAR(200) NOT NULL,
    "category" VARCHAR(80) NOT NULL,
    "subcategory" VARCHAR(80) NOT NULL DEFAULT '',
    "region" VARCHAR(20) NOT NULL,
    "knowledge_type" VARCHAR(30) NOT NULL,
    "exam_relevance" VARCHAR(10) NOT NULL,
    "summary" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "read_time" VARCHAR(30) NOT NULL DEFAULT '',
    "image" VARCHAR(500) NOT NULL DEFAULT '',
    "image_alt" VARCHAR(300) NOT NULL DEFAULT '',
    "keywords" TEXT[],
    "key_terms" TEXT[],
    "learning_objective" TEXT[],
    "core_concept" TEXT NOT NULL,
    "details" JSONB NOT NULL DEFAULT '{}',
    "related_cases" TEXT[],
    "related_articles" TEXT[],
    "related_glossary" TEXT[],
    "references" JSONB NOT NULL DEFAULT '[]',
    "ai" JSONB,
    "demo" BOOLEAN NOT NULL DEFAULT false,
    "status" "ContentStatus" NOT NULL DEFAULT 'published',
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by_id" TEXT,

    CONSTRAINT "kb_articles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "glossary_terms" (
    "slug" VARCHAR(80) NOT NULL,
    "term" VARCHAR(120) NOT NULL,
    "term_key" VARCHAR(120) NOT NULL,
    "category" VARCHAR(40) NOT NULL,
    "body_region" VARCHAR(20) NOT NULL,
    "definition" TEXT NOT NULL,
    "reporting_example" TEXT NOT NULL DEFAULT '',
    "preferred_alternatives" TEXT[],
    "avoid_using" TEXT[],
    "related_terms" TEXT[],
    "clinical_pearl" TEXT NOT NULL DEFAULT '',
    "search_synonyms" TEXT[],
    "status" "ContentStatus" NOT NULL DEFAULT 'published',
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by_id" TEXT,

    CONSTRAINT "glossary_terms_pkey" PRIMARY KEY ("slug")
);

-- CreateTable
CREATE TABLE "toolkit_resources" (
    "id" VARCHAR(80) NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "title_key" VARCHAR(160) NOT NULL,
    "category" VARCHAR(30) NOT NULL,
    "pdf" VARCHAR(500) NOT NULL,
    "pdf_status" VARCHAR(15) NOT NULL DEFAULT 'placeholder',
    "thumbnail" VARCHAR(500) NOT NULL DEFAULT '',
    "status" "ContentStatus" NOT NULL DEFAULT 'published',
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by_id" TEXT,

    CONSTRAINT "toolkit_resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "testimonials" (
    "id" VARCHAR(80) NOT NULL,
    "quote" VARCHAR(1000) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "course" VARCHAR(120) NOT NULL DEFAULT '',
    "rating" SMALLINT NOT NULL DEFAULT 5,
    "status" "ContentStatus" NOT NULL DEFAULT 'draft',
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by_id" TEXT,

    CONSTRAINT "testimonials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coach_drafts" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "case_id" TEXT NOT NULL,
    "sections" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "coach_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exam_attempts" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "case_id" VARCHAR(80) NOT NULL,
    "case_code" VARCHAR(30) NOT NULL,
    "status" "AttemptStatus" NOT NULL DEFAULT 'active',
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "duration_seconds" INTEGER NOT NULL,
    "deadline_at" TIMESTAMP(3) NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "impression" TEXT NOT NULL DEFAULT '',
    "report_id" TEXT,
    "submitted_at" TIMESTAMP(3),
    "timed_out" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "exam_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reports" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "case_id" VARCHAR(80) NOT NULL,
    "case_code" VARCHAR(30) NOT NULL,
    "case_title" VARCHAR(200) NOT NULL,
    "region" VARCHAR(20) NOT NULL,
    "mode" "ReportMode" NOT NULL,
    "sections" JSONB,
    "text" TEXT,
    "impression" TEXT,
    "attempt_id" TEXT,
    "client_key" VARCHAR(100),
    "started_at" TIMESTAMP(3),
    "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "timed_out" BOOLEAN NOT NULL DEFAULT false,
    "score" SMALLINT NOT NULL,
    "engine" VARCHAR(30) NOT NULL,
    "feedback" JSONB NOT NULL,

    CONSTRAINT "reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saved_items" (
    "user_id" TEXT NOT NULL,
    "kind" "SavedKind" NOT NULL,
    "ref" VARCHAR(80) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saved_items_pkey" PRIMARY KEY ("user_id","kind","ref")
);

-- CreateTable
CREATE TABLE "learning_events" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "kind" "LearningKind" NOT NULL,
    "ref" VARCHAR(80) NOT NULL,
    "label" VARCHAR(200) NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "learning_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "referrals" (
    "id" TEXT NOT NULL,
    "referrer_id" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "status" "ReferralStatus" NOT NULL DEFAULT 'invited',
    "plan" "PlanId",
    "referred_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "joined_at" TIMESTAMP(3),
    "rewarded_at" TIMESTAMP(3),

    CONSTRAINT "referrals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_messages" (
    "id" TEXT NOT NULL,
    "user_id" TEXT,
    "name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "topic" VARCHAR(60) NOT NULL,
    "message" VARCHAR(5000) NOT NULL,
    "ip" VARCHAR(64),
    "handled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kb_imports" (
    "id" TEXT NOT NULL,
    "file_name" VARCHAR(200) NOT NULL,
    "rows" JSONB NOT NULL,
    "counts" JSONB NOT NULL,
    "as_drafts" BOOLEAN,
    "added" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "applied_at" TIMESTAMP(3),

    CONSTRAINT "kb_imports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payments_receipt_no_key" ON "payments"("receipt_no");

-- CreateIndex
CREATE UNIQUE INDEX "payments_stripe_session_id_key" ON "payments"("stripe_session_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_stripe_payment_intent_id_key" ON "payments"("stripe_payment_intent_id");

-- CreateIndex
CREATE INDEX "payments_user_id_created_at_idx" ON "payments"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "payments_status_created_at_idx" ON "payments"("status", "created_at");

-- CreateIndex
CREATE INDEX "token_grants_user_id_created_at_idx" ON "token_grants"("user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "cases_code_key" ON "cases"("code");

-- CreateIndex
CREATE INDEX "cases_status_position_idx" ON "cases"("status", "position");

-- CreateIndex
CREATE UNIQUE INDEX "kb_articles_kb_id_key" ON "kb_articles"("kb_id");

-- CreateIndex
CREATE UNIQUE INDEX "kb_articles_slug_key" ON "kb_articles"("slug");

-- CreateIndex
CREATE INDEX "kb_articles_status_position_idx" ON "kb_articles"("status", "position");

-- CreateIndex
CREATE UNIQUE INDEX "glossary_terms_term_key_key" ON "glossary_terms"("term_key");

-- CreateIndex
CREATE INDEX "glossary_terms_status_position_idx" ON "glossary_terms"("status", "position");

-- CreateIndex
CREATE UNIQUE INDEX "toolkit_resources_title_key_key" ON "toolkit_resources"("title_key");

-- CreateIndex
CREATE INDEX "toolkit_resources_status_position_idx" ON "toolkit_resources"("status", "position");

-- CreateIndex
CREATE INDEX "testimonials_status_position_idx" ON "testimonials"("status", "position");

-- CreateIndex
CREATE INDEX "coach_drafts_user_id_updated_at_idx" ON "coach_drafts"("user_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "exam_attempts_report_id_key" ON "exam_attempts"("report_id");

-- CreateIndex
CREATE INDEX "exam_attempts_user_id_started_at_idx" ON "exam_attempts"("user_id", "started_at");

-- CreateIndex
CREATE INDEX "exam_attempts_status_deadline_at_idx" ON "exam_attempts"("status", "deadline_at");

-- CreateIndex
CREATE UNIQUE INDEX "reports_attempt_id_key" ON "reports"("attempt_id");

-- CreateIndex
CREATE INDEX "reports_user_id_submitted_at_idx" ON "reports"("user_id", "submitted_at");

-- CreateIndex
CREATE INDEX "reports_user_id_case_id_idx" ON "reports"("user_id", "case_id");

-- CreateIndex
CREATE UNIQUE INDEX "reports_user_id_client_key_key" ON "reports"("user_id", "client_key");

-- CreateIndex
CREATE INDEX "learning_events_user_id_at_idx" ON "learning_events"("user_id", "at");

-- CreateIndex
CREATE UNIQUE INDEX "referrals_referred_user_id_key" ON "referrals"("referred_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "referrals_referrer_id_email_key" ON "referrals"("referrer_id", "email");

-- CreateIndex
CREATE INDEX "support_messages_created_at_idx" ON "support_messages"("created_at");

-- CreateIndex
CREATE INDEX "kb_imports_applied_at_idx" ON "kb_imports"("applied_at");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "token_grants" ADD CONSTRAINT "token_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "token_grants" ADD CONSTRAINT "token_grants_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "token_grants" ADD CONSTRAINT "token_grants_referral_id_fkey" FOREIGN KEY ("referral_id") REFERENCES "referrals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cases" ADD CONSTRAINT "cases_contributor_id_fkey" FOREIGN KEY ("contributor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cases" ADD CONSTRAINT "cases_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_drafts" ADD CONSTRAINT "coach_drafts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_drafts" ADD CONSTRAINT "coach_drafts_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_attempts" ADD CONSTRAINT "exam_attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_items" ADD CONSTRAINT "saved_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_events" ADD CONSTRAINT "learning_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_referrer_id_fkey" FOREIGN KEY ("referrer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_referred_user_id_fkey" FOREIGN KEY ("referred_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- At most one ACTIVE exam attempt per user + case (prevents double-charging on concurrent starts).
CREATE UNIQUE INDEX "exam_attempts_one_active_per_case" ON "exam_attempts" ("user_id", "case_id") WHERE "status" = 'active';

-- Faster case-insensitive referral invite lookups are handled by storing emails lowercased.
