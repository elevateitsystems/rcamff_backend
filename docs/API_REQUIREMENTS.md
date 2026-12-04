# API Requirements (Suggested)

These are **suggestions** derived from the frontend's data flows. Paths, naming and transport are up to the backend developer, provided the **response shapes match the frontend types** (or an agreed mapping is documented). Each endpoint lists the frontend page or component that needs it.

---

## 0. Conventions

| Topic | Suggestion |
|---|---|
| Base URL | `/api/v1` (configure the frontend with a `NEXT_PUBLIC_API_URL` variable; ⚠️ Needs Confirmation) |
| Format | JSON, UTF-8, camelCase keys |
| Auth | **HttpOnly, Secure, SameSite=Lax session cookie** (recommended: same-site with the Next.js app, nothing readable by JS) **or** `Authorization: Bearer <token>`. See INTEGRATION §3 |
| Auth levels | 🌐 Public · 🔐 Authenticated · 👤 Owner (derived from the session, never from a body/query `userId`) · 🛡️ Admin |
| Dates | ISO 8601 UTC strings. Responses that drive timers include `serverNow` |
| IDs | Opaque strings; content uses the existing ids/slugs (`elbow-001`, `technical-adequacy`, `KB-AGE-012`) |
| Money | AUD number (e.g. `99`, `29.95`) |
| Lists | `{ "items": [...], "total": n }`. Pagination params `page`, `pageSize` are optional: the frontend paginates client-side today, so returning everything is acceptable for the current data volumes (8 cases, 12 articles, 51 terms, 32 PDFs) |
| Errors | `{"error": {"code": "STRING_CODE", "message": "Human readable", "fields": {"email": "…"}}}` with the right HTTP status |
| Status codes | 200 OK · 201 Created · 204 No Content · 400 validation · 401 unauthenticated · 403 forbidden/suspended · 404 not found · 409 conflict (duplicate, already submitted) · 422 business-rule blocked · 429 rate-limited · 500 |
| Idempotency | Endpoints that charge tokens or create reports accept an `Idempotency-Key` header, or are idempotent by design (noted below) |

Standard error codes used below: `VALIDATION_ERROR`, `UNAUTHENTICATED`, `FORBIDDEN`, `ACCOUNT_SUSPENDED`, `NOT_FOUND`, `EMAIL_TAKEN`, `INVALID_CREDENTIALS`, `CASE_LOCKED`, `COACH_LIMIT_REACHED`, `NO_EXAMINER_ATTEMPTS`, `EXAM_NOT_AVAILABLE`, `ATTEMPT_EXPIRED`, `ATTEMPT_NOT_ACTIVE`, `ALREADY_SUBMITTED`, `DUPLICATE_INVITE`, `PAYMENT_REQUIRED`, `CONFLICT`.

**Messages:** the frontend already displays specific messages (listed in BUSINESS_LOGIC). Return them in `error.message` so the UI can show them unchanged.

---

## 1. Authentication — `lib/auth/store.ts`

| # | Method & path | Auth | Purpose | Frontend |
|---|---|---|---|---|
| A1 | `POST /auth/register` | 🌐 | Create account | `SignupForm` |
| A2 | `POST /auth/login` | 🌐 | Start session | `LoginForm` |
| A3 | `POST /auth/logout` | 🔐 | End session | Sidebar "Log out", suspended screen |
| A4 | `GET /auth/me` | 🔐 | Current user (session restore on every page load) | `AuthProvider`, `RequireAuth`, `GuestOnly` |
| A5 | `POST /auth/forgot-password` | 🌐 | Email a reset link | `/forgot-password` |
| A6 | `POST /auth/reset-password` | 🌐 (token) | Set a new password | `/reset-password` |
| A7 | `POST /auth/change-password` | 🔐 | Optional: change while signed in | Settings → "Change password" (⚠️ Needs Confirmation) |

**A1 request**
```json
{
  "name": "Rensy C",
  "email": "rensy@example.edu",
  "password": "at-least-8-chars",
  "accountType": "student",
  "profession": "Chiropractic",
  "institution": "Murdoch University",
  "studyYear": "2",
  "acceptedTerms": true,
  "acceptedEducationalDisclaimer": true,
  "referralCode": "WXR-RENSY-27"
}
```
- `accountType` is `student|educator|professional`.
- `studyYear` only for students. `profession` = Field of study (student), Role (educator: Lecturer, Clinical Educator, Tutor, Academic, Other) or Profession (professional).
- `institution` must be from the list for student/educator; free text (workplace) for professional.
- `referralCode` is optional (⚠️ Needs Confirmation; no UI field yet).

**A1 response 201** → `{ "user": SessionUser }`. The frontend then redirects to `/login?registered=1`, so creating a session here is optional.
Errors: `409 EMAIL_TAKEN` "An account with this email already exists. Try logging in." · `400 VALIDATION_ERROR` (password < 8, missing fields, institution not in list).

**SessionUser** (returned by A1, A2, A4; matches `lib/session.ts`):
```json
{
  "id": "usr-01H…",
  "name": "Sarah Jenkins",
  "email": "student@writexray.edu.au",
  "role": "student",
  "accountType": "student",
  "profession": "Radiography",
  "institution": "University of Sydney (USYD)",
  "studyYear": "3rd Year (B.Rad.Sci)",
  "experience": "",
  "goal": "",
  "onboarded": true,
  "plan": "semester",
  "planStartedAt": "2026-07-16",
  "status": "active"
}
```

**A2 request** `{ "email": "…", "password": "…" }` → **200** `{ "user": SessionUser }` + session cookie.
Errors: `400` "Please enter your email and password." · `401 INVALID_CREDENTIALS` "Incorrect email or password." · `403 ACCOUNT_SUSPENDED`.

**A4** → `200 { "user": SessionUser }` or `401` when signed out. It must be cheap: it is called on every app load.

**A5 request** `{ "email": "…" }` → **always 200** `{ "ok": true }` (no account enumeration). Send an email with a single-use link to `/reset-password?token=…`.

**A6 request** `{ "token": "…", "password": "new-password" }` → `200 { "ok": true }`. Errors: `400` invalid/expired token, password < 8.
> The current reset page takes `?email=` and has an email field. It needs a small frontend change to use `?token=` (see INTEGRATION §10).

---

## 2. Current user, settings, learning — `lib/auth/store.ts`, `lib/store/settings.ts`, `lib/store/learning.ts`

| # | Method & path | Auth | Purpose | Frontend |
|---|---|---|---|---|
| U1 | `PATCH /me` | 👤 | Update profile: `name`, `profession`, `institution`, `studyYear` | Profile → Overview (`updateUser`) |
| U2 | `GET /me/settings` | 👤 | Get settings (defaults if none) | Settings, Preferences, Coach default, Reduce motion |
| U3 | `PUT /me/settings` | 👤 | Replace settings | Settings "Save changes", Preferences |
| U4 | `GET /me/learning` | 👤 | Saved items + recent activity | Dashboard, Progress, KB "Saved only", Saved tab, BookmarkButton |
| U5 | `PUT /me/saved/{kind}/{ref}` / `DELETE /me/saved/{kind}/{ref}` | 👤 | Save / unsave (`kind` = `article`\|`glossary`) | BookmarkButton, Saved tab (`toggleSaved`) |
| U6 | `POST /me/learning-events` | 👤 | Record that a resource was opened | KB article, glossary term, toolkit download (`recordLearning`) |

**U1 request** `{ "name": "Sarah Jenkins", "profession": "Radiography", "institution": "Macquarie University", "studyYear": "3" }` → `200 { "user": SessionUser }`. Email, role and plan are **not** editable here.

**U2/U3 body** (`UserSettings`):
```json
{
  "defaultMode": "coach", "coachGuidance": true, "dailyGoal": 2,
  "practiceReminders": true, "feedbackReady": true, "newCases": true, "weeklySummary": false,
  "reducedMotion": false,
  "studyGoal": "Prepare for exams / OSCEs",
  "learningObjectives": ["Report systematically using AABCS"],
  "focusRegions": ["Elbow", "Wrist"],
  "examDate": "2027-03-01"
}
```

**U4 response** (`LearningState`):
```json
{
  "savedArticles": ["technical-adequacy", "clear-impression"],
  "savedGlossary": ["anterior-humeral-line"],
  "activity": [
    { "kind": "article", "ref": "technical-adequacy", "label": "Assessing technical adequacy", "at": "2026-11-29T10:02:11.000Z" },
    { "kind": "toolkit", "ref": "chest-reporting-checklist", "label": "Chest Reporting Checklist", "at": "2026-11-28T08:40:00.000Z" }
  ]
}
```

**U5** → `200 { "saved": true|false }`.
**U6 request** `{ "kind": "article|glossary|toolkit", "ref": "slug-or-id", "label": "Title" }` → `204`. Apply the de-duplication and 30-item cap from BUSINESS_LOGIC §13.

---

## 3. Pricing, entitlements, billing — `lib/store/pricing.ts`, `lib/store/account.ts`, `lib/entitlements.ts`

| # | Method & path | Auth | Purpose | Frontend |
|---|---|---|---|---|
| P1 | `GET /pricing` | 🌐 | Plans + products (resolved) | Pricing page, plan cards, Checkout, Billing, Purchase dialog, entitlements |
| P2 | `GET /me/entitlements` | 👤 | Plan state + Examiner balance | Sidebar, Dashboard, Case Library/Overview, Workspace, Billing, Exam gate |
| P3 | `GET /me/billing` | 👤 | Payments, token grants, attempts summary (ledger) | Billing tab |
| P4 | `POST /checkout/plan` | 👤 | Buy/activate a plan | `/checkout` (`CheckoutForm`) |
| P5 | `POST /checkout/product` | 👤 | Buy a top-up or Exam Elite™ | `PurchaseDialog` |
| P6 | `POST /webhooks/payments` | provider signature | Confirm payment → activate plan / grant tokens | (server-to-server) |

**P1 response** (`ResolvedPricing`):
```json
{
  "plans": {
    "free":     { "id": "free", "name": "Free Access", "priceAud": 0, "price": "$0", "durationDays": null, "period": "Elbow + Knee cases", "fullLibrary": false, "examinerAttempts": 0, "summary": "Two complete cases — Elbow and Knee — …", "features": ["Elbow case (WXR-ELB-001)", "…"] },
    "semester": { "id": "semester", "name": "Semester Pass", "priceAud": 99, "price": "AUD $99", "durationDays": 120, "period": "120 days", "fullLibrary": true, "examinerAttempts": 3, "summary": "…", "features": ["Unlimited Coach Mode", "…"] },
    "annual":   { "id": "annual", "name": "Professional Annual", "priceAud": 149, "price": "AUD $149", "durationDays": 365, "period": "1 year", "fullLibrary": true, "examinerAttempts": 5, "summary": "…", "features": ["…"] }
  },
  "products": {
    "topup-1":    { "id": "topup-1", "name": "Examiner Top-Up · 1 attempt", "priceAud": 29, "tokens": 1, "description": "One additional Examiner attempt.", "expires": false },
    "topup-3":    { "id": "topup-3", "name": "Examiner Top-Up · 3 attempts", "priceAud": 79, "tokens": 3, "description": "…", "expires": false },
    "topup-5":    { "id": "topup-5", "name": "Examiner Top-Up · 5 attempts", "priceAud": 119, "tokens": 5, "description": "…", "expires": false },
    "exam-elite": { "id": "exam-elite", "name": "Exam Elite™", "priceAud": 499, "tokens": 50, "description": "50 non-expiring Examiner/OSCE attempts with advanced exam features.", "expires": false }
  }
}
```

**P2 response** (`Entitlements`; see BUSINESS_LOGIC §1.2):
```json
{
  "plan": { "id": "semester", "name": "Semester Pass", "fullLibrary": true, "examinerAttempts": 3, "price": "AUD $99", "period": "120 days", "summary": "…" },
  "planActive": true,
  "startedAt": "2026-07-16",
  "endsAt": "2026-11-13T00:00:00.000Z",
  "daysLeft": 12,
  "fullLibrary": true,
  "examiner": { "planAllowance": 3, "bonus": 3, "used": 2, "total": 6, "remaining": 4 },
  "serverNow": "2026-12-01T03:00:00.000Z"
}
```

**P3 response**
```json
{
  "payments": [ { "id": "pay-1", "receipt": "WXR-000123", "item": "Examiner Top-Up · 3 attempts", "amountAud": 79, "createdAt": "2026-10-02T05:00:00.000Z" } ],
  "grants":   [ { "id": "grt-1", "source": "top-up", "amount": 3, "label": "Examiner Top-Up · 3 attempts", "createdAt": "2026-10-02T05:00:00.000Z" } ],
  "attempts": [ { "id": "att-1", "caseId": "chest-004", "caseCode": "WXR-CHE-004", "startedAt": "2026-10-19T09:25:00.000Z", "status": "submitted" } ]
}
```

**P4 request** `{ "planId": "semester" }`
- **Free:** `200 { "user": SessionUser }` (plan set to free; ⚠️ Needs Confirmation whether downgrading is allowed).
- **Paid:** `200 { "checkoutUrl": "https://provider/…" }` or `{ "clientSecret": "…" }`. The plan is activated by P6 after payment. Return URL: `/profile?tab=billing&updated=1`.
- Errors: `400` unknown plan.

**P5 request** `{ "productId": "topup-3" }` → same pattern as P4. On payment success: Payment + TokenGrant. The UI shows "{n} Examiner attempts added (receipt {receipt})".

> **Demo/simulated mode (optional):** if the owner wants to keep the Phase 1 "no charge" behaviour for demos, a server flag can make P4/P5 complete immediately and return `{ "payment": Payment, "grant"?: TokenGrant, "user"?: SessionUser }`. ⚠️ Needs Confirmation.

---

## 4. Cases — `lib/store/content.ts` (`usePublished("cases")`, `usePublishedCase`)

| # | Method & path | Auth | Purpose | Frontend |
|---|---|---|---|---|
| C1 | `GET /cases` | 🔐 | Published cases, **student-safe fields** | Case Library, Dashboard, Progress, My Reports, recommendations, KB related cases |
| C2 | `GET /cases/{id}` | 🔐 | One published case, student-safe (+ attribution) | Case Overview, Workspace |
| C3 | `GET /cases/{id}/gold-standard` | 👤 | Gold Standard, only if the user has a submitted report for the case | Feedback "Model / Gold Standard" tab, Gold Standard page |
| C4 | `GET /members/public?ids=` | 🔐 | Public attribution data (optional if C1/C2 embed it) | `CaseAttributionBanner`, `CaseAttributionCard` |

**Student-safe case** (C1 items / C2): every `CaseItem` field **except** `pathology`, `goldStandard`, `rubric`, `acceptedTerminology`, `whyItMatters` and (optionally) `coachHints`. Plus computed fields and embedded attribution:
```json
{
  "id": "elbow-001", "code": "WXR-ELB-001",
  "title": "Elbow — Fall onto an outstretched hand", "subtitle": "Lateral elbow pain and reduced extension",
  "region": "Elbow", "modality": "X-Ray", "examination": "Right elbow radiographs — AP and lateral",
  "difficulty": "Beginner", "caseType": "series",
  "views": [ { "label": "AP" }, { "label": "Lateral", "image": "https://cdn…/elbow-001-lateral.jpg" } ],
  "access": "free", "modes": ["coach", "exam"], "examMinutes": 15, "averageCompletionMinutes": 12,
  "targetProfessions": ["Radiography", "Chiropractic"],
  "presentingQuestion": "Is there a bony injury to explain this patient's elbow pain after a fall?",
  "reportingTask": "Write a structured AABCS report …",
  "learningObjectives": ["…"],
  "patient": { "age": 27, "gender": "Female", "clinicalHistory": "…", "indication": "Query fracture.", "referrer": "…" },
  "relatedArticles": ["mechanisms-of-injury", "technical-adequacy"],
  "coachHints": { "adequacy": ["…"], "alignment": ["…"] },
  "featured": false,
  "contributorId": "fac-samantha-reyes", "reviewerId": "fac-michael-carter",
  "contributor": { "id": "fac-samantha-reyes", "name": "Dr. Samantha Reyes", "credentials": "BMedSc (Hons), DACBR", "designation": "gold-standard-contributor", "founding": true },
  "reviewer":    { "id": "fac-michael-carter", "name": "Dr. Michael Carter", "credentials": "FRANZCR", "designation": "senior-clinical-reviewer", "founding": false }
}
```
Locked (premium) cases are still returned: the UI shows a lock and allows preview. Only `coachHints` should be omitted for cases the user can't open in Coach Mode.

**C3 response** `{ "sections": { "adequacy": "…", "alignment": "…", "bones": "…", "cartilage": "…", "softTissues": "…", "impression": "…" }, "author": "…" }`. Error `403` if the user has no submitted report for the case.
> Alternatively, include the Gold Standard inside the report response (R3), since both pages are opened with `?report=`.

---

## 5. Coach drafts — `lib/store/reports.ts`

| # | Method & path | Auth | Purpose | Frontend |
|---|---|---|---|---|
| D1 | `GET /me/drafts` | 👤 | All drafts (optional `?caseId=`) | Dashboard, Case Library, Case Overview, My Reports, Workspace |
| D2 | `POST /me/drafts` | 👤 | Create a draft | Workspace autosave (first save) |
| D3 | `PATCH /me/drafts/{id}` | 👤 | Update sections (autosave ~700 ms) | Workspace autosave, "Save Draft" |
| D4 | `DELETE /me/drafts/{id}` | 👤 | Delete | "Clear Report", My Reports delete |

**Draft object**
```json
{ "id": "drf-…", "caseId": "elbow-001", "mode": "coach",
  "sections": { "adequacy": "AP and lateral projections…", "alignment": "" },
  "createdAt": "2026-11-30T09:00:00.000Z", "updatedAt": "2026-11-30T09:12:44.000Z" }
```
- **D2** `{ "caseId": "elbow-001", "sections": {…} }` → `201 Draft`. Validate section lengths (600/600/700/600/700/500) and that the case is published and openable (`CASE_LOCKED`).
- **D3** `{ "sections": {…} }` → `200 Draft`. This endpoint is called frequently, so keep it fast and consider rate limiting per draft (e.g. ≤ 2/s).

---

## 6. Reports and marking — `lib/store/reports.ts`, `lib/feedback/engine.ts`

| # | Method & path | Auth | Purpose | Frontend |
|---|---|---|---|---|
| R1 | `POST /me/reports/coach` | 👤 | Submit a Coach report → mark → store | Workspace "Submit Report for Feedback" |
| R2 | `GET /me/reports` | 👤 | All submitted reports (with feedback), newest first | Dashboard, Progress, My Reports, Case Overview attempts, Feedback (next-case recommendation) |
| R3 | `GET /me/reports/{id}` | 👤 | One report (+ optionally the Gold Standard) | Feedback page, Gold Standard page |
| R4 | `GET /me/progress` | 👤 | Optional server-computed `ProgressSummary` | Dashboard, Progress (BUSINESS_LOGIC §10) |

**R1 request**
```json
{
  "caseId": "elbow-001",
  "draftId": "drf-…",
  "sections": { "adequacy": "…", "alignment": "…", "bones": "…", "cartilage": "…", "softTissues": "…", "impression": "…" }
}
```
- Server steps: validate → `coachBlocker` (`403 CASE_LOCKED` / `422 COACH_LIMIT_REACHED`) → mark → create the report → delete the draft.
- Errors: `400` "Complete at least one section before submitting for feedback."
- **Idempotency:** a second submit with the same `draftId` (or `Idempotency-Key`) returns the existing report (`200`) instead of creating a duplicate.

**R1/R3 response** (`ReportRecord`):
```json
{
  "id": "rpt-…", "caseId": "elbow-001", "caseCode": "WXR-ELB-001",
  "caseTitle": "Elbow — Fall onto an outstretched hand", "region": "Elbow",
  "mode": "coach",
  "sections": { "adequacy": "…" },
  "text": null, "impression": null, "attemptId": null,
  "startedAt": "2026-11-30T09:00:00.000Z", "submittedAt": "2026-11-30T09:20:00.000Z", "timedOut": false,
  "feedback": {
    "engine": "demo-rules-v2", "score": 72, "grade": "C", "gradeLabel": "Credit",
    "summary": "A competent report with some gaps. Strongest section: Adequacy. Soft Tissue needs the most attention — e.g. elevated anterior fat pad.",
    "wordCount": 118,
    "domains": [
      { "key": "adequacy", "title": "Adequacy", "score": 9, "max": 10, "percent": 90, "rating": "Excellent",
        "comment": "Clear and complete. …", "covered": ["AP and lateral projections"], "missed": [],
        "didWell": ["Reported: AP and lateral projections"], "improve": [],
        "suggestion": "State the projections provided, …", "nextStep": "Keep this standard on your next case.",
        "article": "technical-adequacy" }
    ],
    "termsUsed": ["anterior humeral line"], "termsMissed": ["lipohaemarthrosis"], "discouraged": [],
    "strengths": ["Adequacy: excellent (9/10)"], "improvements": ["Soft Tissue: elevated anterior fat pad"],
    "recommendedArticles": ["airspace-opacity", "precise-language", "mechanisms-of-injury"],
    "whyItMatters": { "missedFinding": "…", "clinicalImpact": "…", "remediationTip": "…" }
  },
  "goldStandard": { "sections": { "…": "…" }, "author": "…" }
}
```
`goldStandard` is optional (only on R3, only for the owner).

---

## 7. Examiner attempts — `lib/store/account.ts`

| # | Method & path | Auth | Purpose | Frontend |
|---|---|---|---|---|
| E1 | `POST /me/exam-attempts` | 👤 | Start (or resume) an attempt; consumes 1 token | `ExamStartDialog` |
| E2 | `GET /me/exam-attempts?status=active` | 👤 | List attempts (active, for My Reports / case page) | My Reports, Case Overview, Billing ledger |
| E3 | `GET /me/exam-attempts/{id}` | 👤 | One attempt with timer data | Exam workspace (`readAttempt`) |
| E4 | `PATCH /me/exam-attempts/{id}` | 👤 | Autosave `text`/`impression` (~500 ms debounce) | Exam workspace |
| E5 | `POST /me/exam-attempts/{id}/submit` | 👤 | Submit → mark → report | Exam workspace submit, time-up dialog |

**E1 request** `{ "caseId": "knee-002" }`
- **Idempotent per user + case:** if an active attempt exists, return it with `"charged": false` and `200`.
- Otherwise check `examBlocker` and create it: `201` with `"charged": true`.
- Errors: `422 NO_EXAMINER_ATTEMPTS` "You have no Examiner attempts remaining. Top up to start an attempt." · `403 CASE_LOCKED` · `422 EXAM_NOT_AVAILABLE`.

**Attempt object** (E1/E3/E4):
```json
{
  "attempt": {
    "id": "att-…", "caseId": "knee-002", "status": "active",
    "startedAt": "2026-11-30T10:00:00.000Z", "durationSeconds": 900,
    "text": "", "impression": "", "reportId": null, "submittedAt": null, "timedOut": false
  },
  "charged": true,
  "secondsLeft": 900,
  "serverNow": "2026-11-30T10:00:00.400Z",
  "examiner": { "remaining": 3, "total": 4, "used": 1 }
}
```

**E4 request** `{ "text": "…", "impression": "…" }` → `200 { attempt, secondsLeft, serverNow }`. Errors: `409 ATTEMPT_NOT_ACTIVE`; `422 ATTEMPT_EXPIRED` after the deadline (+ grace).

**E5 request** `{ "text": "…", "impression": "…", "timedOut": false }`
- Server: if the client says `timedOut: false` but the deadline has passed (+ grace), mark it as timed out.
- Manual submit requires an `impression` (`400`).
- Creates the Report (`mode: "exam"`) and sets the attempt `submitted`.
- **Idempotent:** an already-submitted attempt returns `200` with its existing report.
- Response: `{ "report": ReportRecord, "attempt": Attempt }`.

---

## 8. Study Buddy — `lib/store/account.ts`

| # | Method & path | Auth | Purpose | Frontend |
|---|---|---|---|---|
| B1 | `GET /me/referrals` | 👤 | Referral code, referrals, tokens earned | Study Buddy tab |
| B2 | `POST /me/referrals` | 👤 | Invite a buddy | Study Buddy "Send invite" |
| B3 | `POST /me/referrals/{id}/simulate-join` | 👤 (demo only) | Demo button "Simulate join" | Study Buddy tab (⚠️ remove in production, or keep behind a demo flag) |

**B1 response**
```json
{
  "code": "WXR-RENSY-27",
  "rewards": { "referrer": 3, "newStudent": 2 },
  "tokensEarned": 3,
  "referrals": [
    { "id": "ref-…", "name": "Alex Rivera", "email": "alex@example.edu", "status": "joined", "plan": "semester", "createdAt": "2026-10-01T…", "joinedAt": "2026-10-05T…" },
    { "id": "ref-…", "name": "Jordan Lee", "email": "jordan@example.edu", "status": "invited", "createdAt": "2026-11-20T…" }
  ]
}
```

**B2 request** `{ "name": "Jordan Lee", "email": "jordan@example.edu" }` → `201 Referral`. Errors: `400` "Enter your study buddy's name." / "Enter a valid email address." · `409 DUPLICATE_INVITE` "You've already invited this email address." ⚠️ Needs Confirmation: send an invite email.

---

## 9. Public content — `lib/store/content.ts`

| # | Method & path | Auth | Purpose | Frontend |
|---|---|---|---|---|
| K1 | `GET /knowledge-base` | 🌐 | Published articles (without `ai`) | KB list, coach reading links, feedback recommendations, dashboard, saved tab |
| K2 | `GET /knowledge-base/{slug}` | 🌐 | One published article (without `ai`) | KB article page |
| G1 | `GET /glossary` | 🌐 | Published terms | Glossary list, Coach "Glossary Quick Search", KB related terms, saved tab |
| G2 | `GET /glossary/{slug}` | 🌐 | One published term | Glossary term page |
| T1 | `GET /toolkit` | 🌐 | Published toolkit resources | Toolkit page |
| T2 | `GET /toolkit/{id}/download` | 🌐 (or 🔐 ⚠️) | Redirect to / stream the PDF; can also record the learning event | Toolkit "Download" |
| S1 | `GET /testimonials` | 🌐 | Published testimonials | Home page |
| S2 | `POST /support/messages` | 🌐 | ⚠️ Optional contact form | Support page |

- Search for KB and glossary is client-side today (titles, KB ID, keywords, synonyms). Returning the full published list is enough. Optional server search params: `?q=&category=&region=&type=`.
- The **KnowledgeArticle**, **GlossaryTerm**, **ToolkitResource** and **Testimonial** shapes are in DATABASE_REQUIREMENTS §6.

---

## 10. Admin APIs (🛡️ admin only)

### 10.1 Content collections — `AdminCollectionManager` (`useCollection`, `saveCollection`, `resetCollection`)
The same pattern applies to `cases`, `articles` (KB), `glossary`, `toolkit` and `testimonials`:

| # | Method & path | Purpose |
|---|---|---|
| M1 | `GET /admin/{collection}` | All items, including drafts and hidden fields (`?status=published\|draft`, `?q=` optional) |
| M2 | `GET /admin/{collection}/{id}` | One item (full) |
| M3 | `POST /admin/{collection}` | Create (body = full item; `status` = `draft`\|`published`) |
| M4 | `PUT /admin/{collection}/{id}` | Replace/update |
| M5 | `PATCH /admin/{collection}/{id}/status` | `{ "status": "published" \| "draft" }` (Publish/Unpublish) |
| M6 | `DELETE /admin/{collection}/{id}` | Delete (confirmed in the UI) |
| M7 | `POST /admin/{collection}/restore-defaults` | ⚠️ Needs Confirmation (demo feature: resets to seed content) |

Identifier per collection: cases `id`, articles `slug` (plus immutable unique `kbId`), glossary `slug`, toolkit `id`, testimonials `id`. On create, the frontend generates the id/slug from the title (`slugify`: lowercase, non-alphanumerics → `-`, max 60 chars, random suffix if taken). The server may generate it instead and return it.

**Validation per collection** (mirror the admin form):
- **cases:**
  - required: `title`, `subtitle`, `code`, `presentingQuestion`, `patient.clinicalHistory`, `goldStandard.sections.impression`;
  - `contributorId ≠ reviewerId` → `400` "Contributor and reviewer must be different members — the review has to be independent.";
  - both ids must reference non-student members;
  - derive `caseType` from the number of views;
  - recommended: rubric `maxPoints` total 100, unique `code`.
- **articles:**
  - required: `kbId` (unique, immutable after create), `title`, `cardTitle`, `category`, `summary`, `description`, `learningObjective` (non-empty), `coreConcept`;
  - enums for `region`, `knowledgeType` and `examRelevance`.
- **glossary:** required `term` (unique), `definition`; enums for `category` and `bodyRegion` (the admin form also allows `General`).
- **toolkit:** required `title` (unique), `pdf`; `category` enum; `pdfStatus` enum.
- **testimonials:** required `quote`, `name`; `rating` 1–5.

### 10.2 Uploads
| # | Method & path | Purpose | Frontend |
|---|---|---|---|
| F1 | `POST /admin/uploads` (multipart `file`, `purpose` = `case-view`\|`article-image`\|`toolkit-thumbnail`\|`toolkit-pdf`) | Store a file and return `{ "url": "https://…", "width": 1400, "height": 1050 }` | Case views editor, KB image, toolkit thumbnail (`ImageField`, `ViewsEditor`), toolkit PDF path |

Images: accept JPG/PNG/WebP up to 20 MB. The frontend currently downsizes to ≤1400 px before upload; the server may also generate thumbnails. Uploads replace today's data URLs.

### 10.3 Knowledge Base spreadsheet import (⚠️ Needs Confirmation: real parsing)
| # | Method & path | Purpose |
|---|---|---|
| I1 | `POST /admin/knowledge-base/imports` (multipart `file`) | Parse `.xlsx/.xls/.csv` → analysed preview |
| I2 | `POST /admin/knowledge-base/imports/{id}/apply` | Apply with `{ "asDrafts": true }` |
| I3 | `GET /admin/knowledge-base/imports/latest` | "Last spreadsheet import" note |

**I1 response**
```json
{
  "id": "imp-…", "fileName": "WXR_Knowledge_Base_Master.xlsx",
  "columns": ["KB ID", "Title", "Category", "Region", "Knowledge Type", "Exam Relevance", "Read Time", "Summary", "Learning Objective"],
  "counts": { "rows": 9, "new": 3, "update": 2, "unchanged": 2, "error": 2 },
  "rows": [
    { "row": 2, "kbId": "KB-AGE-012", "title": "Age-Related Alignment Changes", "region": "Spine", "knowledgeType": "Concept", "status": "update",
      "changes": [ { "field": "Read time", "from": "9 min read", "to": "10 min read" } ] },
    { "row": 9, "kbId": "KB-CHE-016", "title": "Pneumothorax Signs", "status": "error", "error": "Learning Objective is required.", "changes": [] }
  ]
}
```
**I2 response** `{ "added": ["Scaphoid Fracture Assessment"], "updated": 2, "skipped": 2, "appliedAt": "…" }`.
**I3 response** `{ "at": "…", "file": "…", "added": 3, "updated": 2, "skipped": 2 }` or `204`.

### 10.4 Pricing — `lib/store/pricing.ts`
| # | Method & path | Purpose |
|---|---|---|
| PR1 | `GET /admin/pricing` | Editable config (`PricingConfig`) |
| PR2 | `PUT /admin/pricing` | Save all plan + product edits |
| PR3 | `POST /admin/pricing/restore-defaults` | ⚠️ Needs Confirmation |

**PR2 body** (`PricingConfig`):
```json
{
  "plans": {
    "free":     { "name": "Free Access", "priceAud": 0, "durationDays": null, "examinerAttempts": 0, "summary": "…", "features": ["…"] },
    "semester": { "name": "Semester Pass", "priceAud": 99, "durationDays": 120, "examinerAttempts": 3, "summary": "…", "features": ["…"] },
    "annual":   { "name": "Professional Annual", "priceAud": 149, "durationDays": 365, "examinerAttempts": 5, "summary": "…", "features": ["…"] }
  },
  "products": {
    "topup-1": { "name": "Examiner Top-Up · 1 attempt", "priceAud": 29, "tokens": 1 },
    "topup-3": { "name": "…", "priceAud": 79, "tokens": 3 },
    "topup-5": { "name": "…", "priceAud": 119, "tokens": 5 },
    "exam-elite": { "name": "Exam Elite™", "priceAud": 499, "tokens": 50 }
  }
}
```
Validation: names non-empty; prices ≥ 0 (free fixed at 0); `durationDays` ≥ 1 for paid plans and null for free; `examinerAttempts` ≥ 0; product `tokens` ≥ 1.

### 10.5 Members — `lib/store/users.ts`, `app/(dashboard)/admin/users/page.tsx`
| # | Method & path | Purpose |
|---|---|---|
| UM1 | `GET /admin/members` | All members (`?q=&role=&status=&designation=`) |
| UM2 | `POST /admin/members` | Add faculty member |
| UM3 | `PATCH /admin/members/{id}` | Update credentials / designation / founding (+ name/email for faculty records) |
| UM4 | `PATCH /admin/members/{id}/status` | `{ "status": "active" \| "suspended" }` (not self) |
| UM5 | `GET /admin/members/{id}/credits` | Cases where the member is contributor/reviewer (or compute from `GET /admin/cases`) |
| UM6 | `GET /admin/members/faculty` | Picker list: non-student, active members (or filter UM1) |

**Member object** (`UserRecord`):
```json
{
  "id": "fac-samantha-reyes", "name": "Dr. Samantha Reyes", "email": "s.reyes@writexrayreports.com",
  "role": "educator", "plan": "annual", "status": "active",
  "joinedAt": "2024-11-04T00:00:00.000Z", "lastActiveAt": "2026-11-20T00:00:00.000Z",
  "credentials": "BMedSc (Hons), DACBR", "designation": "gold-standard-contributor", "founding": true
}
```
- **UM2 request** `{ "name": "Dr. Grace Liu", "email": "g.liu@…", "role": "educator"|"admin", "credentials": "MBBS, FRANZCR", "designation": "senior-clinical-reviewer"|null, "founding": false }`. Errors: `400` "Name is required." / "Enter a valid email address." · `409` "Another member already uses this email address."
- **UM3 request** `{ "credentials": "…", "designation": null, "founding": false }`. `designation: null` **removes** it; `founding` is forced to false without a designation. Students cannot receive a designation (`400`).
- **UM4:** `403` when targeting yourself.

### 10.6 Admin dashboard
| # | Method & path | Purpose |
|---|---|---|
| AD1 | `GET /admin/dashboard` | `{ cases: {total, published}, articles: {…}, glossary: {…}, toolkit: {…}, testimonials: {total, published, pending}, members: {total, suspended} }` (or compute from M1 lists) |

---

## 11. Optional future endpoints (frontend has integration points but no requirement yet)

| # | Method & path | Purpose | Status |
|---|---|---|---|
| X1 | `POST /coach/respond` | AI Coach: `{ caseId, domain, kind: "stage"\|"terminology"\|"check"\|"reply", stage?, question?, sectionText? }` → `CoachMessage` | ⚠️ Needs Confirmation (Phase 2). Contract = `lib/coach.ts` `CoachMessage` |
| X2 | `POST /testimonials` | Student testimonial submission (status `draft`) | ⚠️ Needs Confirmation (no UI) |
| X3 | Notification jobs | Practice reminders, new cases, weekly summary, feedback ready | ⚠️ Needs Confirmation |
| X4 | `DELETE /me` / `GET /me/export` | Account deletion / data export (privacy) | ⚠️ Needs Confirmation (no UI) |

**CoachMessage** shape (for X1):
```json
{ "id": "coach-…", "role": "coach", "domain": "alignment", "kind": "hint",
  "title": "Hint · Alignment", "text": "Which two lines are routinely drawn on an elbow series?",
  "bullets": ["Check: …"], "links": [ { "label": "Assessing technical adequacy", "href": "/knowledge-base/technical-adequacy" } ] }
```
`kind` is one of: `question`, `hint`, `explain`, `resource`, `terminology`, `check`, `refusal`, `answer`, `done`.
