# Roles & Permissions

## 1. Actors

| Actor | How identified | Notes |
|---|---|---|
| **Guest** | No session | Can browse marketing pages, pricing, the Knowledge Base, Glossary and Toolkit; can register, log in and reset a password |
| **Student user** | Session with `role = "student"` | Every self-registered account, whatever its **account type** (`student`, `educator`, `professional`). Account type changes form labels only, not permissions |
| **Admin** | Session with `role = "admin"` | Manages content, pricing and members. Has **no** student practice features (no reports, progress, billing or Study Buddy; the Profile page shows only the Overview tab) |
| **Faculty member** | Member record with `role = "educator"` | Created by admins; credited on cases as contributor/reviewer; may hold a designation. ⚠️ **Needs Confirmation:** whether faculty records can sign in. Today they are credit-only records with no password |
| **Suspended user** | `status = "suspended"` | Blocked from the authenticated app, whatever their role |
| **System / jobs** | Server-side | Payment webhooks, auto-submitting expired exam attempts, emails |

## 2. Role vs account type vs designation (three separate concepts)

| Concept | Values | Purpose |
|---|---|---|
| `role` (access control) | `student`, `admin` (session); the member registry also uses `educator` for faculty | Authorisation |
| `accountType` (profile) | `student`, `educator`, `professional` | Sign-up form branch and profile labels ("Field of study" / "Role" / "Profession", "Institution" / "Workplace") |
| `designation` (academic title) | `gold-standard-contributor`, `senior-clinical-reviewer`, `educational-advisor`, none; plus a `founding` flag | Public attribution on cases and feedback |

⚠️ **Needs Confirmation:**
- **How admins are created.** Sign-up always creates `role: "student"`. Recommended: seed the first admin, then let admins promote members or create admins ("Add faculty member" already offers role Faculty or Admin).
- Today the frontend has **two user lists**: login accounts (`lib/auth/store.ts`) and the admin member registry (`lib/store/users.ts`, fed by sign-ins plus faculty seeds). The backend should use **one `users` table**.

## 3. Permission matrix

✅ allowed · ⛔ denied · 👤 own records only · 🔓 published items only

| Resource / action | Guest | Student | Admin |
|---|---|---|---|
| Register, log in, request password reset | ✅ | ⛔ (already signed in) | ⛔ |
| Read own profile, update own profile fields | ⛔ | 👤 | 👤 |
| Read/update own settings | ⛔ | 👤 | 👤 (only overview is used) |
| Read pricing (plans + products) | ✅ | ✅ | ✅ |
| Update pricing | ⛔ | ⛔ | ✅ |
| List/read **published** cases (safe fields only, see §4) | ⛔ (all case pages need login) | 🔓 | ✅ all, incl. drafts and hidden fields |
| Create/update/delete/publish cases | ⛔ | ⛔ | ✅ |
| Read published KB articles, glossary terms, toolkit resources | 🔓 | 🔓 | ✅ all |
| Create/update/delete/publish articles, glossary, toolkit, testimonials | ⛔ | ⛔ | ✅ |
| KB spreadsheet import (preview/commit) | ⛔ | ⛔ | ✅ |
| Read published testimonials | 🔓 | 🔓 | ✅ all |
| Save/unsave articles and terms; record learning activity | ⛔ | 👤 | ⛔ (not used by admin UI) |
| Coach drafts: create/read/update/delete | ⛔ | 👤 (case must be openable) | ⛔ |
| Submit Coach report | ⛔ | 👤 (`coachBlocker` must pass) | ⛔ |
| Start Examiner attempt | ⛔ | 👤 (`examBlocker` must pass) | ⛔ |
| Autosave / submit / read exam attempt | ⛔ | 👤 (active only for saving) | ⛔ |
| Read own reports and feedback | ⛔ | 👤 | ⛔ (⚠️ admin access to student reports is not in the UI) |
| Read Gold Standard of a case | ⛔ | 👤 only via a report the user submitted for that case | ✅ |
| Purchase plan / product | ⛔ | 👤 | ⛔ (no billing for admins) |
| Read own payments, token grants, entitlements | ⛔ | 👤 | ⛔ |
| Study Buddy: read code, invite, list referrals | ⛔ | 👤 | ⛔ |
| List members (with designations), suspend/reactivate | ⛔ | ⛔ | ✅ (cannot suspend self) |
| Create faculty member; edit post-nominals/designation/founding | ⛔ | ⛔ | ✅ |
| Edit name/email of a member | ⛔ | ⛔ | ✅ for `educator` (faculty) records only |
| Read public attribution of a case's contributor/reviewer (name, post-nominals, designation) | ⛔ | ✅ | ✅ |
| Upload images / PDFs | ⛔ | ⛔ | ✅ |
| Admin dashboard counts | ⛔ | ⛔ | ✅ |

**Ownership rule:** every user-owned resource (drafts, attempts, reports, settings, saved items, activity, payments, grants, referrals) must be filtered by the authenticated user id on the server. **Never trust a `userId` sent by the client.** Today every store function takes `userId` as a parameter; the API should derive it from the session.

## 4. Field-level visibility (critical)

The current frontend loads **complete** records into the browser, because there was no server. With a backend these fields **must not be sent to students or the public**:

| Entity | Field(s) | Rule |
|---|---|---|
| Case | `pathology` | Admin only. It is literally the diagnosis ("used for search and admin only — never shown before submission") |
| Case | `goldStandard` (sections + author) | Admin, **or** a student who has a **submitted report for this case** (feedback and Gold Standard pages) |
| Case | `rubric` (maxPoints + keyPoints) | Admin only. Marking happens on the server. The feedback already carries per-domain `max`, `covered` and `missed` |
| Case | `acceptedTerminology` | Admin only (marking input). Feedback carries `termsUsed`/`termsMissed` after submission |
| Case | `whyItMatters` | Admin; students only inside `feedback.whyItMatters` after submission |
| Case | `coachHints` | Admin, or a student allowed to open the case in Coach Mode (or keep them server-side behind a coach endpoint) |
| Case | `status` draft items | Admin only |
| KB article | `ai.teachingFocus`, `ai.feedbackTemplate`, `ai.reviewNotes` | Admin only ("internal — never shown to students") |
| KB article / glossary / toolkit / testimonial | draft items | Admin only |
| User | `passwordHash`, reset tokens, sessions | Never returned |
| User (member) | email, plan, status, activity | Admin only. Public attribution exposes only `id`, `name`, `credentials`, `designation`, `founding` |

> Feedback page note: `feedback.domains[].missed` lists rubric key points **after** submission. That is intended (students learn what they missed).

## 5. Route protection expected by the frontend
| Route group | Rule |
|---|---|
| Marketing, `/knowledge-base`, `/glossary`, `/toolkit` | Public. Personal features (save, saved-only filter, activity) appear only when signed in |
| `/login`, `/signup`, `/forgot-password` | Guest only. Signed-in users are redirected to `redirectTo` (safe relative path) or their home |
| `/student/dashboard`, `/cases*`, `/workspace*`, `/my-reports`, `/progress`, `/profile`, `/settings`, `/subscription`, `/checkout` | Any signed-in user. Admins are sent to their own dashboard after login; student features don't appear in their navigation |
| `/admin/*` | Admin only. Non-admins are redirected to `/student/dashboard` |

The API must enforce the same rules: **401** when there is no or an invalid session; **403** for a role or ownership violation; **403** with a `suspended` error code for suspended accounts.

## 6. Suspension
- `status: "active" | "suspended"` on the user. Admins toggle it from User Management (with confirmation) and cannot suspend themselves.
- Suspended users:
  - should be refused at login, or get a session that only allows logout;
  - must have every authenticated API call rejected;
  - see "Your account is suspended" in the UI.
- Reactivation restores access. ⚠️ **Needs Confirmation:** suspension reason/notes and an email to the user are not in the UI.
