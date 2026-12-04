# Backend Requirements by Feature

Each feature uses the same template. Endpoint IDs (e.g. **A1**) refer to `API_REQUIREMENTS.md`; rule references (e.g. **BL §2**) refer to `BUSINESS_LOGIC.md`; entities refer to `DATABASE_REQUIREMENTS.md`.

---

## F1. Registration
- **How it works:** a guest chooses an account type and fills the type-specific fields. The account is created; the user then logs in.
- **Frontend sends:** name, email, password, accountType, profession, institution, studyYear, consent flags (optional referralCode ⚠️).
- **Frontend needs back:** success or a specific error message.
- **DB operations:** INSERT `users` (role `student`, plan `free`, status `active`), INSERT default `user_settings`. Optionally link a referral (⚠️ BL §8).
- **Endpoints:** A1.
- **Auth:** public, guest only.
- **Validation:**
  - email format; unique, case-insensitive;
  - password ≥ 8;
  - required fields per account type;
  - institution must be in the institutions list (student/educator);
  - both consent checkboxes true.
- **Errors:** 409 `EMAIL_TAKEN`; 400 field errors; 429 rate limit.

## F2. Login, session, logout
- **How it works:** email + password → session. Every page restores the session (A4). Logout returns to `/`.
- **Frontend sends:** email, password.
- **Frontend needs back:** `SessionUser` (role decides the home page: `/admin/dashboard` or `/student/dashboard`).
- **DB operations:** SELECT user by email; verify the hash; create the session; update `lastActiveAt`.
- **Endpoints:** A2, A3, A4.
- **Auth:** public (A2), authenticated (A3, A4).
- **Validation:** non-empty fields; same generic error for unknown email and wrong password.
- **Errors:** 401 `INVALID_CREDENTIALS`; 403 `ACCOUNT_SUSPENDED`; 429 brute-force protection.

## F3. Forgot / reset / change password
- **How it works (required):** request a reset → email with a single-use token link → set a new password. Today's demo skips the email (BL §14).
- **Frontend sends:** email (A5); token + password (A6).
- **DB operations:** INSERT `password_reset_tokens` (hashed, expiring); UPDATE `users.passwordHash`; mark the token used; revoke sessions.
- **Endpoints:** A5, A6 (A7 optional).
- **Auth:** public.
- **Validation:** password ≥ 8; token valid, not expired, not used.
- **Errors:** A5 always 200; A6 400 invalid/expired token.
- **Frontend change needed:** the reset page must read `?token=` (INTEGRATION §10).

## F4. Profile and settings
- **How it works:** a user edits name, profession, institution and study year (Overview) and preferences/settings (Preferences tab, `/settings`).
- **Frontend sends:** U1 partial profile; U3 the full `UserSettings` object.
- **Frontend needs back:** the updated `SessionUser` / `UserSettings`.
- **DB operations:** UPDATE `users`; UPSERT `user_settings`.
- **Endpoints:** U1, U2, U3.
- **Auth:** owner.
- **Validation:** name non-empty; `defaultMode` ∈ {coach, exam}; `dailyGoal` 1–3; `focusRegions` ⊂ body regions; `examDate` a valid date or empty.
- **Errors:** 400.

## F5. Pricing display
- **How it works:** pricing cards, checkout, billing and entitlements use the current pricing config.
- **Frontend needs back:** `ResolvedPricing` (P1).
- **DB operations:** SELECT `plans`, `products`.
- **Endpoints:** P1 (public); admin PR1–PR3.
- **Caching:** safe to cache briefly; invalidate on admin save.

## F6. Entitlements and access control
- **How it works:** every student page shows plan status and Examiner balance, and locks premium cases (BL §1).
- **Frontend needs back:** `Entitlements` (P2), including `serverNow`.
- **DB operations:** read `users.plan/planStartedAt`, `plans`, SUM(`token_grants.amount`), COUNT(`exam_attempts`).
- **Endpoints:** P2 (and the same checks inside D2, R1, E1, E5).
- **Auth:** owner.
- **Business rules:** BL §1.2–1.5 (⚠️ allowance semantics need confirmation).

## F7. Plan purchase (checkout)
- **How it works:** choose a plan → confirm → pay → plan activated → Billing shows "Your access has been updated…".
- **Frontend sends:** planId.
- **Frontend needs back:** a provider checkout URL/secret, or (demo mode) an immediate result; then the updated user/entitlements.
- **DB operations:** INSERT `payments` (pending→paid); UPDATE `users.plan`, `planStartedAt = today`. Optionally INSERT `token_grants` (source `plan`; ⚠️ BL §1.2).
- **Endpoints:** P4, P6.
- **Auth:** owner (webhook: provider signature).
- **Validation:** planId exists; free needs no payment.
- **Errors:** 400 unknown plan; 402/422 payment failure.
- **Needs Confirmation:** provider; extend vs restart an active plan; downgrade to free; refunds (BL §6).

## F8. Top-ups and Exam Elite™
- **How it works:** buy a product → tokens added → toast "{n} Examiner attempts added (receipt …)".
- **Frontend sends:** productId.
- **DB operations:** INSERT `payments`; INSERT `token_grants` (source `top-up` / `exam-elite`, amount = product.tokens at purchase time).
- **Endpoints:** P5, P6.
- **Auth:** owner.
- **Errors:** 400 unknown product; payment errors.

## F9. Billing & Payments tab
- **How it works:** shows the current plan, the attempts breakdown and ledger, purchase options, and payment history with receipt view.
- **Frontend needs back:** entitlements (P2), payments, grants, attempts (P3), pricing (P1), case codes for attempt labels.
- **DB operations:** SELECTs only.
- **Endpoints:** P1, P2, P3.
- **Auth:** owner.

## F10. Case Library and Case Overview
- **How it works:** list published cases with lock state, best score and draft badges; the overview shows case context, attribution, modes and attempt history.
- **Frontend needs back:** student-safe cases (C1/C2) with embedded `contributor`/`reviewer` public data; the user's reports (R2), drafts (D1) and active attempts (E2); entitlements (P2).
- **DB operations:** SELECT published `cases` (+ views, attribution members).
- **Endpoints:** C1, C2 (C4 optional), R2, D1, E2, P2.
- **Auth:** authenticated (all case pages require login today).
- **Security:** strip hidden fields (ROLES §4). **This is the most important change from Phase 1.**
- **Errors:** 404 for unknown or draft cases (the UI shows "Case not available").

## F11. Coach Mode workspace (drafts + submission)
- **How it works:** BL §3. The editor autosaves the draft, and Submit marks the report.
- **Frontend sends:** draft create/update `{caseId, sections}`; submit `{caseId, draftId?, sections}`.
- **Frontend needs back:** the draft id; then the report id (for the redirect to `/workspace/{caseId}/feedback?report={id}&submitted=1`).
- **DB operations:** INSERT/UPDATE/DELETE `coach_drafts`; INSERT `reports`; DELETE the draft on submit.
- **Endpoints:** D1–D4, R1.
- **Auth:** owner.
- **Validation:** section limits (BL §3); at least one section on submit; case openable; `coachBlocker`.
- **Errors:** 403 `CASE_LOCKED`; 422 `COACH_LIMIT_REACHED`; 400; 409 duplicate submit (or return the existing report).

## F12. Contextual Coach and Glossary Quick Search
- **How it works:** BL §9. Phase 1 content is predefined in the frontend (`lib/coach.ts`). Glossary quick search uses the published glossary (G1).
- **Backend need now:** **none** beyond G1 and `coachHints` in C2 (if kept client-side).
- **Future (⚠️):** X1 `POST /coach/respond` for an AI coach that must never reveal the diagnosis.

## F13. Examiner Mode
- **How it works:** BL §2 (start consumes a token; idempotent per case; server-timed; autosave; leave and resume; time-up submit).
- **Frontend sends:** start `{caseId}`; autosave `{text, impression}`; submit `{text, impression, timedOut}`.
- **Frontend needs back:** the attempt with `startedAt`, `durationSeconds`, `secondsLeft`, `serverNow`; the updated balance; the report id on submit.
- **DB operations:** INSERT `exam_attempts` (in a transaction with the balance check); UPDATE text/impression; INSERT `reports`; UPDATE the attempt to `submitted`.
- **Endpoints:** E1–E5, P2.
- **Auth:** owner.
- **Validation:** `examBlocker`; text ≤ 4000, impression ≤ 600; only active attempts are editable; deadline (+ grace).
- **Errors:** 422 `NO_EXAMINER_ATTEMPTS`; 403 `CASE_LOCKED`; 422 `EXAM_NOT_AVAILABLE`; 409 `ATTEMPT_NOT_ACTIVE`; 422 `ATTEMPT_EXPIRED`; idempotent submit.
- **Jobs (⚠️):** auto-submit expired active attempts.

## F14. Marking (feedback generation)
- **How it works:** BL §5. A deterministic rule engine produces the `FeedbackResult`.
- **Where:** **server-side**, inside R1 and E5. The rubric, accepted terminology and Gold Standard must not be sent to the browser.
- **Implementation:** port `lib/feedback/engine.ts` (pure TypeScript) or reimplement it with identical outputs. Store `engine` = `"demo-rules-v2"`.
- **Needs Confirmation:** a future AI marker.

## F15. Feedback page and Gold Standard comparison
- **How it works:** shows the stored `FeedbackResult`, the student's report, the Gold Standard and attribution; recommends the next case and KB reading.
- **Frontend needs back:** report (R3) including `goldStandard` for the owner; case (C2); published articles (K1); the user's reports (R2) and cases (C1) for the next-case recommendation; contributor/reviewer.
- **DB operations:** SELECTs.
- **Endpoints:** R3 (+ C3), C2, K1, R2, C1.
- **Auth:** owner of the report.
- **Errors:** 404 when the report is missing or not owned (the UI shows "Feedback not found"); 404 when the report's `caseId` doesn't match the URL case.

## F16. My Reports, Dashboard, Progress
- **How it works:** combine active attempts, drafts and reports; compute analytics (BL §10).
- **Frontend needs back:** R2, D1, E2, C1, P2, U4 (and optionally R4).
- **DB operations:** SELECTs; DELETE a draft (D4).
- **Auth:** owner.

## F17. Knowledge Base, Glossary, Toolkit (public) + saving and activity
- **How it works:** public browsing; signed-in users can save items and their opens are recorded (BL §13).
- **Frontend needs back:** published lists/items without internal fields (K1, K2, G1, G2, T1); learning state (U4).
- **Frontend sends:** save/unsave (U5); learning events (U6); toolkit download (T2).
- **DB operations:** SELECT published content; UPSERT/DELETE `saved_items`; INSERT `learning_events` (de-duplicate, cap 30).
- **Auth:** public reads; owner for personal data.
- **Errors:** 404 unknown or draft slug (the UI shows not found).
- **Files:** toolkit PDFs and images served from storage/CDN. Download is enabled only when `pdfStatus = "ready"`.

## F18. Study Buddy referrals
- **How it works:** BL §8.
- **Frontend sends:** invite `{name, email}`.
- **Frontend needs back:** code, rewards, referrals, tokens earned (B1).
- **DB operations:** INSERT `referrals`; on qualifying join: UPDATE the referral, INSERT `token_grants` for the referrer (+3) and the new student (+2, ⚠️ not implemented in the frontend).
- **Endpoints:** B1, B2 (B3 demo only).
- **Auth:** owner.
- **Validation:** name required; email valid; not already invited by this user (case-insensitive). Recommended: cannot invite your own email.
- **Needs Confirmation:** the link mechanism, invite emails, eligibility, abuse limits.

## F19. Testimonials
- **How it works:** admins create, edit and publish testimonials; the home page shows published ones.
- **Endpoints:** S1 (public), M1–M7 for `testimonials` (admin).
- **Validation:** quote and name required; rating 1–5.
- **Needs Confirmation:** a student submission flow (X2).

## F20. Support contact
- **Today:** a `mailto:` link; no backend.
- **Optional:** S2 stores the message and emails support (⚠️ Needs Confirmation).

## F21. Admin content management (cases, KB, glossary, toolkit)
- **How it works:** list/search/filter, create/edit, draft/publish, delete, restore defaults; see PROJECT_FEATURES §6.
- **Frontend sends:** full item objects (shapes in DATABASE §6).
- **Frontend needs back:** full items including hidden fields; the created id/slug.
- **DB operations:** CRUD on the collection tables (+ `case_views`).
- **Endpoints:** M1–M7, F1.
- **Auth:** admin.
- **Validation:** API §10.1 (required, unique, immutable `kbId`, contributor ≠ reviewer, enums).
- **Errors:** 400 validation; 409 unique conflicts (`code`, `kbId`, `term`, `title`, `slug`).
- **Audit (recommended):** `updatedBy`, `updatedAt`.

## F22. Case attribution (contributor and reviewer)
- **How it works:** admins pick members for a case; students see name, post-nominals and designation on Case Overview and Feedback.
- **Frontend needs back:** the faculty picker list (UM6) for admins; embedded public member data on cases for students.
- **DB operations:** `cases.contributorId`/`reviewerId` FKs; SELECT member public fields.
- **Validation:** the members exist and are not students; contributor ≠ reviewer.
- **Note:** if a member is deleted or loses their designation, attribution shows a reduced version (no designation) or is hidden when the member is missing.

## F23. Knowledge Base spreadsheet import
- **How it works:** BL §11 (the demo uses fixed sample rows).
- **Endpoints:** I1–I3.
- **DB operations:** parse the file → match by `kbId` → INSERT/UPDATE `kb_articles`; INSERT `kb_import_jobs`.
- **Validation:** file type `.xlsx/.xls/.csv`; size limit (⚠️); row rules (BL §11).
- **Needs Confirmation:** the full column mapping, Google Sheets sync, overwriting rules for other fields.

## F24. Pricing management
- **How it works:** admins edit plan and product values and save. Changes are visible immediately.
- **Endpoints:** PR1–PR3.
- **Validation:** API §10.4.
- **Audit:** recommended.

## F25. Member management and designations
- **How it works:** list/filter/search members; suspend/reactivate; add faculty; assign/change/remove designation and the founding flag; view credited cases.
- **Endpoints:** UM1–UM6.
- **DB operations:** SELECT/INSERT/UPDATE `users`; SELECT `cases` by contributor/reviewer.
- **Validation:** email unique and valid; no designation for students; cannot suspend yourself; name/email editable only for faculty records.
- **Errors:** 409 email taken; 403 self-suspension; 400.

## F26. Admin dashboard
- **Frontend needs back:** counts per collection (total/published), pending testimonials, members and suspended counts.
- **Endpoint:** AD1 (or derive from list endpoints).

## F27. Demo-only features (decide before production)
| Feature | Where | Recommendation |
|---|---|---|
| "Reset demo data" | Profile → Overview (`ResetDemoDataButton`), sample-data banners | ⚠️ Remove in production, or keep for demo accounts only (server endpoint that resets the user's records to seed) |
| Sample history (`sample: true`) | `lib/seed.ts` | Seed only for demo accounts, if at all |
| "Simulate join" (Study Buddy) | StudyBuddyTab | Remove, or put behind a demo flag (B3) |
| "Restore defaults" (content, pricing) | Admin managers | ⚠️ Probably remove, or restrict to non-production |
| Demo credentials hint | `.env` comment, login demo accounts | Remove from production |
