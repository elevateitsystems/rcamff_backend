# Backend Developer Checklist

A practical, prioritised list of everything the backend must deliver for the existing frontend. Each item references the detailed spec. **P0** = required for a usable launch · **P1** = required for a complete Phase 1 feature set · **P2** = admin and supporting features · **P3** = optional or future (⚠️ needs owner confirmation).

Before starting, confirm the open decisions in `README.md` §7. Items marked ⚠️ below depend on them.

---

## Phase 0 — Foundations (P0)
- [ ] Choose and confirm the stack (`.env` suggests PostgreSQL + Auth.js-style auth + SMTP email) ⚠️
- [ ] Project setup, environment config, migrations, seed runner
- [ ] Standard JSON error format and error codes (API §0)
- [ ] Request validation layer (schemas mirroring the frontend types)
- [ ] Auth middleware: session → user; role guard (`admin`); owner scoping (never trust a client `userId`)
- [ ] Suspension guard (403 `ACCOUNT_SUSPENDED`)
- [ ] Rate limiting (login, register, forgot-password, autosave endpoints)
- [ ] CORS (only if the API is on a separate origin)
- [ ] Logging and basic monitoring

## Phase 1 — Accounts and access (P0)
**Database:** `users`, `user_settings`, `password_reset_tokens`, (`sessions`)
- [ ] A1 Register (account-type fields, institution list validation, consent flags, unique email)
- [ ] A2 Login (generic error, suspended check) and A3 Logout
- [ ] A4 Current user (fast; called on every load)
- [ ] A5/A6 Forgot and reset password with emailed single-use tokens ⚠️ email provider
- [ ] U1 Update profile; U2/U3 Settings (defaults on first read)
- [ ] Seed admin account(s) and decide how admins are created ⚠️ ROLES §2
- [ ] Institutions list (19 values) available to validation

## Phase 2 — Content delivery (P0)
**Database:** `cases`, `case_views`, `kb_articles`, `glossary_terms`, `toolkit_resources`, `testimonials`, `plans`, `products`
- [ ] Seed all content from the frontend files, **keeping ids, slugs and codes** (DATABASE §8)
- [ ] C1/C2 student-safe case responses with embedded contributor/reviewer public data
- [ ] **Strip hidden fields** (`pathology`, `rubric`, `acceptedTerminology`, `goldStandard`, `whyItMatters`, and conditionally `coachHints`) — ROLES §4
- [ ] K1/K2 articles without `ai.*`; G1/G2 glossary; T1 toolkit; S1 testimonials (published only)
- [ ] P1 pricing (resolved plans + products)
- [ ] File serving for case images, article images and toolkit PDFs (storage/CDN) ⚠️

## Phase 3 — Entitlements and practice (P0)
**Database:** `coach_drafts`, `reports`, `exam_attempts`, `token_grants`
- [ ] P2 Entitlements calculation (BL §1.2), with `serverNow` ⚠️ allowance semantics
- [ ] Shared policy functions: `caseLocked`, `coachBlocker`, `examBlocker` (BL §1.3–1.5)
- [ ] **Port the marking engine** `lib/feedback/engine.ts` to the server (identical results; store `engine`) ⚠️ AI later
- [ ] D1–D4 Coach drafts (section limits, case must be openable)
- [ ] R1 Submit Coach report (blocker, mark, create report, delete draft, idempotent)
- [ ] R2/R3 Reports list and detail (owner only); include the Gold Standard on R3 for the owner (or C3)
- [ ] E1 Start exam attempt (transactional balance check, one active per user + case, idempotent)
- [ ] E2/E3 Attempt list and detail with `secondsLeft` and `serverNow`
- [ ] E4 Autosave (active only, deadline + grace) ⚠️ grace period
- [ ] E5 Submit (impression required unless timed out; server-side time-out detection; idempotent)
- [ ] Job or lazy rule for expired active attempts ⚠️ auto-submit

## Phase 4 — Payments and billing (P0 for paid launch)
**Database:** `payments` (+ link to `token_grants`)
- [ ] Payment provider integration ⚠️ (Stripe suggested), AUD, receipts/invoices ⚠️ GST
- [ ] P4 Plan checkout (`planStartedAt = today` on success; extend vs restart ⚠️)
- [ ] P5 Product checkout (top-ups, Exam Elite™ → token grant)
- [ ] P6 Webhook: verify signature, idempotent, activate plan / grant tokens
- [ ] P3 Billing data (payments, grants, attempts for the ledger)
- [ ] Optional demo mode that completes purchases without charging ⚠️
- [ ] Refund handling ⚠️

## Phase 5 — Learning personalisation and referrals (P1)
**Database:** `saved_items`, `learning_events`, `referrals`
- [ ] U4 Learning state; U5 save/unsave; U6 record event (de-duplicate, cap 30)
- [ ] T2 Toolkit download (optional; logs activity)
- [ ] B1 Referral code (unique, persistent) + list + tokens earned
- [ ] B2 Invite (name, valid email, no duplicates) ⚠️ invite email
- [ ] Referral join logic: link at sign-up ⚠️, mark joined on an eligible purchase, +3 referrer grant, +2 new-student grant ⚠️
- [ ] B3 "Simulate join" only behind a demo flag, or remove ⚠️
- [ ] R4 Optional server progress summary (else the frontend computes it from R2)

## Phase 6 — Admin (P2)
- [ ] M1–M6 CRUD + publish/unpublish for `cases`, `articles`, `glossary`, `toolkit`, `testimonials` (validation per API §10.1, unique constraints, immutable `kbId`, contributor ≠ reviewer, derived `caseType`)
- [ ] M7 Restore defaults ⚠️ (probably non-production only)
- [ ] F1 Uploads (images ≤20 MB JPG/PNG/WebP; PDFs) → URLs
- [ ] PR1–PR3 Pricing management (validation API §10.4)
- [ ] UM1–UM6 Members: list/filter/search, add faculty, update credentials/designation/founding, suspend/reactivate (not self), credited cases, faculty picker list
- [ ] AD1 Admin dashboard counts
- [ ] I1–I3 KB spreadsheet import (parse, analyse, apply, last import) ⚠️ formats and columns
- [ ] Audit fields (`updatedBy`, `updatedAt`) on content and pricing (recommended)

## Phase 7 — Optional / future (P3) ⚠️
- [ ] X1 AI Coach endpoint (`CoachMessage` contract; never reveals the diagnosis)
- [ ] AI marking (same `FeedbackResult` contract; store the engine id)
- [ ] S2 Support messages (store + email support)
- [ ] X2 Testimonial submissions from students
- [ ] X3 Notification emails (practice reminders, new cases, weekly summary, feedback ready) + scheduler
- [ ] X4 Account deletion and data export
- [ ] Google OAuth sign-in (env vars exist; no UI button yet)
- [ ] Google Sheets sync for the Knowledge Base

## Cross-cutting quality gates
- [ ] Every user-owned query is filtered by the session user
- [ ] No student or public response contains hidden case or article fields (automated test)
- [ ] Token balance cannot go negative under concurrency (transaction / constraint test)
- [ ] Marking parity test: server engine output = frontend engine output for the 8 seed cases
- [ ] Enum strings exactly match the frontend (INTEGRATION §4)
- [ ] Stable ids, slugs and codes for seeded content
- [ ] API documentation (OpenAPI recommended) shared with the frontend developer
- [ ] Staging environment with seeded demo accounts for frontend integration ⚠️

## Handover to the frontend developer
- [ ] Base URL, auth mechanism and CORS details
- [ ] OpenAPI spec / endpoint list with final paths
- [ ] Error code list
- [ ] Test accounts (student on free, student on semester, admin)
- [ ] Payment test mode instructions
- [ ] Any deviations from these documents
