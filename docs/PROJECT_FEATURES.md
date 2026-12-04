# Project Features — Frontend Analysis

Every route and feature in the current frontend, what it does, and the data it uses. The data column names the **store function / data source** used today. `INTEGRATION_REQUIREMENTS.md` maps each one to an API endpoint.

Access legend: **Public** = anyone · **Guest only** = signed-out visitors (signed-in users are redirected to their dashboard) · **Auth** = any signed-in user · **Student** = signed-in non-admin · **Admin** = role `admin`.

---

## 0. Route map

| Route | Access | Purpose | Main data used |
|---|---|---|---|
| `/` | Public | Marketing home page, published testimonials | testimonials (published) |
| `/how-it-works` | Public | Static explainer | — |
| `/pricing` | Public | Plan cards, product info; CTAs differ for guests vs signed-in users | pricing config (`usePricing`) |
| `/about`, `/legal`, `/terms`, `/privacy` | Public | Static content | — |
| `/support` (`/faq` → `/support#faq`) | Public | FAQ + contact form (mailto) | — |
| `/login` | Guest only | Email + password login, `?redirectTo=` support, `?registered=1` banner | `login()` |
| `/signup` | Guest only | Registration (Student / Educator / Healthcare Professional) | `register()` |
| `/forgot-password` | Guest only | Checks the account exists, then links to reset (demo, no email) | `accountExists()` |
| `/reset-password?email=` | Public | Sets a new password (demo, no token) | `resetPassword()` |
| `/student/dashboard` (`/dashboard` → here) | Auth | Student home: progress summary, next case, drafts, recent learning | reports, drafts, learning, cases, entitlements |
| `/cases` | Auth | Case Library with search, filters and sort | cases (published), reports, drafts, entitlements |
| `/cases/[id]` | Auth | Case overview, attribution, mode selection, attempt history | case, reports, drafts, entitlements, members |
| `/workspace/[id]?mode=coach[&draft=&new=1]` | Auth | Coach Mode report writing | case, drafts, reports, settings, articles, glossary |
| `/workspace/[id]?mode=exam[&attempt=]` | Auth | Examiner Mode gate + timed attempt | case, account (attempts/tokens) |
| `/workspace/[id]/feedback?report=[&submitted=1&tab=]` | Auth | Marked feedback for one report | report, case, reports, articles, members |
| `/workspace/[id]/gold-standard?report=` | Auth | Side-by-side student report vs Gold Standard | report, case |
| `/my-reports` | Auth | All drafts, in-progress exam attempts and submitted reports | reports, drafts, account.attempts, cases |
| `/progress` | Auth | Analytics: score timeline, section averages, regions, recommendations | reports, learning, cases |
| `/profile?tab=overview\|preferences\|saved\|billing\|buddy` | Auth (admins: overview only) | Profile, preferences, saved content, billing, Study Buddy | user, settings, learning, account, pricing |
| `/settings` | Auth | Practice, notification and accessibility settings | settings |
| `/subscription` | Auth | Choose a plan (onboarding layout) | pricing, user.plan |
| `/checkout?plan=` | Auth | Confirm a (simulated) plan purchase | pricing, user |
| `/knowledge-base`, `/knowledge-base/[slug]` | Public (saving needs auth) | Article library and article reader | articles, cases, glossary, learning |
| `/glossary`, `/glossary/[slug]` | Public (saving needs auth) | Glossary browser and term detail | glossary, learning |
| `/toolkit` | Public | Reporting Toolkit PDF library | toolkit |
| `/admin` → `/admin/dashboard` | Admin | Admin overview counts | all collections, members |
| `/admin/cases` | Admin | Case CRUD, images, rubric, contributor/reviewer | cases, members |
| `/admin/knowledge-base` | Admin | Article CRUD + spreadsheet import (demo) | articles |
| `/admin/glossary` | Admin | Glossary CRUD | glossary |
| `/admin/toolkit` | Admin | Toolkit PDF CRUD | toolkit |
| `/admin/testimonials` | Admin | Testimonial CRUD / publish | testimonials |
| `/admin/pricing` | Admin | Edit plans and products | pricing config |
| `/admin/users` | Admin | Members, suspension, faculty and designations | members, cases |
| `/account`, `/account/subscription`, `/new-report`, `/report-writing-tool` | — | Legacy redirects (to `/profile`, `/profile?tab=billing`, `/cases`) | — |

**Route protection today** (`app/components/RouteGuards.tsx`):
- `(dashboard)` and `(onboarding)` route groups → `RequireAuth`. Signed-out users go to `/login?redirectTo=<path>`.
- `/admin/*` → `RequireAuth role="admin"`. Non-admins are redirected to `/student/dashboard`.
- `(auth)` pages → `GuestOnly`. Signed-in users go to `redirectTo` (when it is a safe relative path) or their home (`/admin/dashboard` or `/student/dashboard`).
- Suspended members see a full-screen "Your account is suspended" message inside the app shell (`SessionGate`).
- The logo links to `/admin/dashboard` for admins and `/` for everyone else.

---

## 1. Public / marketing

| Feature | Description | Backend need |
|---|---|---|
| Home page | Hero, features, how it works and **published testimonials** (`app/(marketing)/components/Testimonials.tsx`) | Public read of published testimonials |
| Pricing page | Plan cards built from the **admin-editable pricing config** (names, prices, durations, Examiner attempts, summaries, feature bullets) and product prices. Guests → `/signup?plan=…`; signed-in users → `/checkout?plan=…` or `/cases?access=free` | Public read of pricing |
| Support page | FAQ (static) and a **contact form** (name, email, topic, message). Submitting opens `mailto:help@writexrayreports.com`; nothing is stored. Topics: Account & sign-in, Subscription & billing, Reporting workspace, Feedback & marking, Learning resources, Something else | ⚠️ **Needs Confirmation:** optional `POST /support/messages` |
| Legal pages | Static Terms, Privacy, Refund, Disclaimer, Copyright, Cookie text | None |
| SEO | `sitemap.ts`, `robots.ts` use `NEXT_PUBLIC_SITE_URL` | None (env var only) |

## 2. Authentication

| Feature | Fields / behaviour | Notes |
|---|---|---|
| **Sign-up** (`SignupForm.tsx`) | Account type **Student / Educator / Healthcare Professional**. Common: Full name, Email, Password (≥8), Confirm password, two required checkboxes (educational disclaimer, terms). **Student:** Field of study (select of 10 professions), Institution (searchable list, must be from the list), Year of study (1–5, Postgraduate, Other). **Educator:** Role (Lecturer, Clinical Educator, Tutor, Academic, Other), Institution. **Professional:** Profession, Workplace / organisation (free text) | Creates role `student`, plan `free`. Duplicate email → "An account with this email already exists. Try logging in." On success → `/login?registered=1&email=…` (the user is **not** auto-logged-in) |
| Institutions | 19 options in `lib/institutions.ts`, including the 8 most recent additions (ACC Adelaide/Melbourne, CQU, Macquarie, Murdoch, NZCC, VU, RMIT) and "Institution not listed" | Validate against the list server-side (or a DB table) |
| **Login** | Email + password; errors "Please enter your email and password." / "Incorrect email or password." Supports `?redirectTo=` | Real session needed |
| **Forgot password** | Checks the account exists ("No account was found…"), then links to reset | Must become: always-success message + emailed reset token |
| **Reset password** | Email + new password (≥8) + confirm | Must require a valid reset token |
| **Logout** | Clears the session and returns to `/` | Invalidate the session |
| Pricing → sign-up | `/signup?plan=semester\|annual` | ⚠️ **Needs Confirmation:** the `plan` parameter is ignored today |

Built-in demo accounts (seeded in `lib/auth/store.ts`): `student@writexray.edu.au` / `demo123student` (Semester Pass started 2026-07-16, now expired) and `admin@writexray.edu.au` / `demo123admin`.

## 3. Student area

### 3.1 Student dashboard (`/student/dashboard`)
Welcome header; plan and Examiner attempts summary; progress KPIs (reports, average/best/latest score, trend, streak, cases completed); **recommended next case**; drafts to continue; recent learning activity; links into the library. All figures are computed with `summariseProgress()` and `recommendNextCase()` (`lib/progress.ts`) from the user's submitted reports.

### 3.2 Case Library (`/cases`)
Cards for every **published** case: code, title, subtitle, region, difficulty, single/series, time estimate, free/premium, lock state, best score, draft indicator.
- **Search** (`?search=`): "case ID, region, examination or clinical history".
- **Filters:** region (`?region=`), difficulty, case type (single/series), availability (`available` / `free` (`?access=free`) / `locked`), status (`new` / `completed` / `draft`).
- **Sort:** `recommended`, `difficulty`, `region`, `time`.
- Locked cases (premium without an active pass) can be previewed but not reported.
- Filtering, sorting and paging are **client-side** today (only 8 cases).

### 3.3 Case overview (`/cases/[id]`)
- Chips (code, region, difficulty, type, minutes, access), title, subtitle.
- **Gold Standard attribution banner:** contributor and reviewer names, post-nominals and designations (`CaseAttributionBanner`).
- X-ray viewer (views, zoom 100–250%, invert, full screen).
- Presenting question, patient history, patient age/gender, referral, examination, views, learning objectives, reporting task.
- **Coach Mode card:** start, continue the latest draft (`&draft=`), or start a new attempt (`&new=1`). Shows the blocker message when not allowed.
- **Examiner Mode card:** tokens remaining; start (opens `ExamStartDialog`, which requires a confirmation checkbox), resume the active attempt, or top up. Shows the blocker message when not allowed.
- **Your attempts on this case:** submitted reports with mode, date, score, and links to Feedback and Gold Standard.

### 3.4 Coach Mode workspace (`/workspace/[id]?mode=coach`)
- **Layout:** case brief row (Presenting Question, Patient History, Reporting Task), image viewer on the left, report editor on the right.
- **Report editor:** a 6-step AABCS stepper. One section is edited at a time, with a character limit per section (adequacy 600, alignment 600, bones 700, cartilage 600, softTissues 700, impression 500). Previous/Next buttons; completion count; word count.
- **Draft autosave** ~700 ms after typing stops. "Save Draft" saves immediately. "Clear Report" asks for confirmation and deletes the draft. Draft resolution order: `?draft=` → latest draft for the case, unless `?new=1`.
- **Submit** with confirmation ("Submitted reports are final and read-only"). Blocked if no section has content or a blocker applies. Produces a marked **report** and deletes the draft, then redirects to the feedback page.
- **Contextual Coach** (tab) for the selected section:
  - The 4-step ladder **Question → Hint → Explanation → Knowledge Base**. Each step is a tab with empty, loading (~0.7 s simulated) and result states.
  - A conversation area: free-text questions, suggested questions, **Terminology**, **Check my section**, and a "Coach is typing…" indicator.
  - The coach refuses diagnosis questions.
  - A Coach on/off toggle (default from settings).
  - All coach responses come from `coachEngine` in `lib/coach.ts` (demo content; the AI integration point).
- **Glossary Quick Search** (tab): searches the published glossary and shows the definition, preferred alternatives, reporting example and a link.
- **Blockers:** "Coach Mode isn't available for this case" when locked, or when the free case has already been completed on Free Access.

### 3.5 Examiner Mode (`/workspace/[id]?mode=exam`)
- **Gate** (no active attempt): tokens remaining, timer length, rules; "Start Examiner attempt" opens a confirmation dialog with the checkbox "I understand that starting uses 1 Examiner attempt…". Starting is idempotent per case.
- **Attempt view** (`&attempt=`):
  - REPORT (≤4000 chars) and CLINICAL IMPRESSION (≤600 chars), autosaved ~500 ms after typing.
  - Countdown timer: chip, ring and progress bar; turns red in the last 60 s. Time allowed, Elapsed and Attempts-left stats. Exam conditions list; disabled "Voice dictation" notice.
  - **Leave exam:** saves the attempt; the timer keeps running.
  - **Time up:** the fields lock and a non-dismissable dialog appears; the attempt is submitted with `timedOut: true`.
  - **Submit:** requires an impression and confirmation, then goes to the feedback page.

### 3.6 Feedback page (`/workspace/[id]/feedback?report=`)
- **Header:** score ring (0–100), grade (HD/D/C/P/N) with label, summary, **Contributor and Reviewer card** directly below the summary, and a demo-marking notice.
- **Tabs:**
  - **AI Feedback:** expandable per-section cards with rating, score/max, comment, what you did well, missing findings, suggestion, next step and a KB link; plus Terminology (used, worth learning, discouraged) and "Why it matters".
  - **Marking Breakdown:** a table of domain, key findings credited, rating and score; total out of 100.
  - **Model / Gold Standard:** the six Gold Standard sections.
  - **Your Report:** read-only.
- **Sidebar:** overall score, strengths, areas to improve, recommended KB reading, suggested next case, "Try this case again", My Reports, and Print.

### 3.7 Gold Standard comparison (`/workspace/[id]/gold-standard?report=`)
Each section shows the student's text next to the Gold Standard. For Examiner reports, the full REPORT text is shown once and the impression is compared.

### 3.8 My Reports (`/my-reports`)
One list combining **in-progress exam attempts**, **drafts** (section completion) and **submitted reports** (score). Filters: status (`draft` / `in-progress` / `submitted`), mode, region, date range (all / 7 / 30 / 90 days), score band (85–100 / 65–84 / 50–64 / 0–49). Drafts can be deleted (with confirmation) or resumed; reports open feedback.

### 3.9 Progress (`/progress`)
Score-over-time chart (coach vs exam points), section averages, strengths and weaknesses, region performance, Examiner average, streak, recommended next case and recent learning. Everything is derived from submitted reports.

### 3.10 Profile (`/profile`)
| Tab | Content | Writes |
|---|---|---|
| Overview | Editable: Full name, Field of study / Role / Profession, Year of study (students), Institution (with suggestions). Read-only: email, account type. Progress snapshot. **Reset demo data** | `updateUser` |
| Preferences | Study goal (chips), exam/placement date, learning objectives (multi), focus regions (multi), daily practice goal (1–3) | `saveSettings` |
| Saved Content | Saved KB articles and glossary terms, with remove | `toggleSaved` |
| Billing & Payments | Current plan (price, start, expiry, days left, Active/Expired), Upgrade/Change plan; Examiner attempts (from plan, top-ups and rewards, used, remaining, ledger); top-up products and Exam Elite™ purchase (demo); payment history with receipt view | `purchaseProduct` |
| Study Buddy | Reward explanation (+3 / +2), a referral code derived from name and id, invite form (name, email; no duplicates), referral list with status, and "Simulate join" (demo) | `inviteBuddy`, `simulateBuddyJoin` |

Admins only see the Overview tab.

### 3.11 Settings (`/settings`)
Default reporting mode (coach/exam), Coach guidance on by default, notification toggles (practice reminders, new case releases, weekly progress summary), Reduce motion. Links to Personal details, Change password (`/reset-password`) and Billing. Saved with an explicit "Save changes" button.

### 3.12 Plan purchase (`/subscription` → `/checkout?plan=`)
Choose a plan, then confirm. A paid plan records a demo payment and sets `plan` and `planStartedAt = today`, then redirects to `/profile?tab=billing&updated=1`. No card is collected.

## 4. Learning resources (public, personalised when signed in)

| Feature | Description |
|---|---|
| **Knowledge Base list** | Search (title, KB ID, keywords, content), filters (category, region, knowledge type), "Saved only" (signed-in), cards with KB ID, category, region, type, read time |
| **KB article** | Rich structured article: intro, learning objectives, core concept, definition, causes, normal appearance, region info, comparison table, assessment steps, reporting examples, common errors, pearl, practice, related cases ("Practise this case"), related articles, related glossary, references. Bookmark (signed-in); records learning activity on open. **Internal `ai.*` fields are never shown** |
| **Glossary list** | Search (with synonyms), browse by category (8) or body region (6), A–Z, pagination of 10 per page |
| **Glossary term** | Definition, reporting example, preferred alternatives, avoid using, related terms, clinical pearl, prev/next. Bookmark; records activity |
| **Reporting Toolkit** | 32 PDF checklists in 6 categories; search and category filter; Download (works when `pdfStatus = "ready"`, otherwise an info toast); records activity |

## 5. Shared UI behaviour relevant to the backend

- **Sidebar** (students): plan badge and Examiner attempts, navigation including **Study Buddy** (`/profile?tab=buddy`), and the user card with Log out.
- **BookmarkButton:** toggles saved state for an article or glossary term; signed-out users are invited to log in.
- **Toasts and confirm dialogs:** destructive or irreversible actions are always confirmed client-side (submit, clear, delete, start exam, purchase, reset).
- **Images:** admin uploads are compressed client-side to JPEG data URLs (longest side ≤1400 px, input ≤20 MB; `lib/image.ts`). With a backend these should become uploaded files with URLs.

## 6. Admin area (`/admin/*`, role `admin`)

All content managers share `AdminCollectionManager`:
- A list table with search, a status filter (published/draft), optional extra filters and 12-per-page pagination.
- "Add", "Edit" (side drawer), "Save as draft", "Save & publish", "Publish/Unpublish", "Delete" (confirm), "Preview" (published only), and "Restore defaults" (reset to the seed content).
- Validation: required fields, unique fields, lock-after-create fields, and optional cross-field validation.

| Page | Fields / features |
|---|---|
| **Admin Dashboard** | Counts: published cases (+ drafts), members (+ suspended), testimonials awaiting review; tiles for each manager with published/total |
| **Case Management** | Title, presenting complaint (subtitle), Case ID (`code`), region, difficulty, **views with photos** (add/rename/upload/remove), **Contributor Name** and **Reviewer Name** (searchable member pickers; must be different people), access (free/premium), examination, pathology (hidden), estimated minutes, Examiner timer minutes, presenting question, reporting task, learning objectives, clinical history, referral indication, Gold Standard per section, rubric points and key points per section, accepted terminology, "why it matters" (missed finding, impact, tip). `caseType` is derived (series if >1 view). The list shows photos, contributor/reviewer and details |
| **Knowledge Base Management** | KB ID (unique, locked after create), title, short title, category, subcategory, region, knowledge type, exam relevance, summary, introduction, read time, image, image alt, keywords, key terms, learning objectives (required), core concept (required), definition, causes, normal appearance, region info, comparison, assessment, reporting examples, key points, concept cards, common errors, pearl, practice, related cases/articles/glossary, references, and **internal AI fields** (teaching focus, feedback template, review notes). Filters: category, region, type. **Import Spreadsheet** (demo): choose `.xlsx/.xls/.csv` or the demo sheet → simulated read → preview (new / update / unchanged / error per row, with field diffs) → "add new as drafts" option → confirm → applied → success summary; "Last spreadsheet import" note. Google Sheets sync is shown as "Coming soon" |
| **Glossary Management** | Term (unique), category, body region, definition (required), reporting example, preferred alternatives, avoid using, search synonyms, clinical pearl, related term slugs. Filters: category, region |
| **Reporting Toolkit Management** | Title (unique), category (6), PDF path/URL (required), PDF status (`placeholder`/`ready`), optional thumbnail. Filters: category, PDF status; "Open PDF" when ready |
| **Testimonial Management** | Quote (required), name (required), course/profession, rating 1–5; publish to show on the home page. ⚠️ **Needs Confirmation:** there is no public submission form, so "submissions" would come from elsewhere |
| **Pricing Management** | Per plan: name, price AUD (free fixed at $0), access days (free has none), included Examiner attempts, description, feature bullets. Per product: name, price AUD, attempts. Save / restore defaults |
| **User Management** | **Founding Faculty overview** (count per designation; click to filter); search (name, email, post-nominals, designation); filters by role (student / faculty / admin / suspended) and designation; table with member, role and access, designation badge, activity (joined / last active), status; **Suspend / Reactivate** (not yourself); **Manage** drawer: edit post-nominals; assign, change or remove a designation (+ "Founding" flag); edit name/email for faculty records only; list of cases credited on; **Add faculty member** (name, email unique and valid, role faculty/admin, post-nominals, designation) |
