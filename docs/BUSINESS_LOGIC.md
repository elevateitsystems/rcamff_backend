# Business Logic & Workflows

This document explains the rules the frontend implements today and how they should work on the server. The **source file** for each rule is given so you can read the exact implementation. Where the server takes over a rule, it must produce **the same results** the frontend shows today, unless the project owner decides otherwise (⚠️ Needs Confirmation).

> **Golden rule:** anything that affects access, money, tokens, marks or hidden content **must be decided on the server**. The frontend checks today are for UX only.

---

## 1. Plans, access and entitlements
Source: `lib/plans.ts`, `lib/entitlements.ts`, `lib/store/pricing.ts`

### 1.1 Plans (admin-editable values; defaults shown)
| Plan id | Name | Price (AUD) | Duration | Full library | Examiner attempts included |
|---|---|---|---|---|---|
| `free` | Free Access | 0 | none (no expiry) | No (free cases only) | 0 |
| `semester` | Semester Pass | 99 | 120 days | Yes | 3 |
| `annual` | Professional Annual | 149 | 365 days | Yes | 5 |

- Passes are **one-time payments**. They **do not auto-renew**.
- Admins can change the name, price, duration (paid plans), included attempts, summary and feature bullets. The plan **ids** and the free plan's $0 price and lack of duration are fixed.
- `fullLibrary` is a property of the plan definition (`false` for free, `true` for paid), not admin-editable.

### 1.2 Entitlement calculation (per user, at request time)
```
started      = user.planStartedAt (date) or null
endsAt       = started + plan.durationDays days   (null when no duration)
planActive   = endsAt is null OR endsAt > now
daysLeft     = endsAt ? max(0, ceil((endsAt - now) / 1 day)) : null
fullLibrary  = plan.fullLibrary AND planActive

planAllowance = plan.examinerAttempts             (current plan; see ⚠️ below)
bonus         = SUM(tokenGrants.amount)            (top-ups, Exam Elite, referral rewards)
used          = COUNT(examAttempts)                (every started attempt, any status)
total         = planAllowance + bonus
remaining     = max(0, total - used)
```

⚠️ **Needs Confirmation (important business decision):**
- **After a paid plan expires**, the frontend still counts its `examinerAttempts` in `planAllowance`, so the student keeps those attempts. Should unused plan attempts expire with the plan?
- **When a student buys a new plan**, `used` still counts all attempts ever made. A student who used 3 attempts on a Semester Pass and buys another gets **0** new plan attempts, not 3. The likely intention is that each purchase grants its allowance. A cleaner server design is to **record plan purchases as token grants** (source `plan`) and drop `planAllowance` entirely.

### 1.3 Case access
- A case is `free` or `premium` (`case.access`). In the seed data, `elbow-001` and `knee-002` are free.
- `caseLocked = case.access == "premium" AND NOT fullLibrary`.
- **Previewing** a case (`/cases/[id]`) is always allowed, even when locked. Hidden fields must still be stripped (see ROLES §4).

### 1.4 Coach Mode blocker (`coachBlocker`)
In order:
1. If the case is locked:
   - Paid plan expired → "Your {plan name} has ended. Renew to keep practising the full case library."
   - Otherwise → "This case is part of the full library. Free Access includes the Elbow and Knee cases."
2. If the user is **not** on an active full-library plan **and** already has a **submitted coach report** for this case → "You've completed this free case. Choose a pass to practise it again and unlock the full library." (Free users get **one** Coach submission per free case.)
3. Otherwise allowed.

The server must enforce this when a Coach report is **submitted**. Optionally enforce it when a draft is created too; the UI already hides the editor.

### 1.5 Examiner Mode blocker (`examBlocker`)
In order:
1. `case.modes` does not include `exam` → "Examiner Mode isn't available for this case."
2. Case locked → "This case is part of the full library. Choose a pass to unlock it."
3. `remaining <= 0`:
   - `total == 0` → "Examiner Mode needs Examiner attempts. They're included with the Semester Pass and Professional Annual, or available as top-ups."
   - otherwise → "You've used all of your Examiner attempts. Top up to keep testing yourself, or keep practising in Coach Mode."

The server must enforce this when an attempt is **started**.

---

## 2. Examiner attempt lifecycle
Source: `lib/store/account.ts`, `app/(dashboard)/workspace/[id]/ExamWorkspace.tsx`, `app/components/ui/ExamStartDialog.tsx`

```
[gate] --start (confirmed)--> ACTIVE --(submit | time up)--> SUBMITTED
                                 |  ^
                       autosave text/impression (while active)
```

1. **Start** (`startExamAttempt`):
   - The user must tick the confirmation "I understand that starting uses 1 Examiner attempt…" (UI).
   - **Idempotent per user + case:** if an `active` attempt already exists for this case, return it **without charging** (`charged: false`). Double clicks, refreshes and navigation must never consume a second token.
   - Otherwise check `examBlocker` (no tokens → error "You have no Examiner attempts remaining. Top up to start an attempt.").
   - Create the attempt: `status = "active"`, `startedAt = now (server time)`, `durationSeconds = case.examMinutes * 60`, empty `text`/`impression`. Creating it **consumes one token**, because tokens used = count of attempts.
   - Use a DB transaction or unique constraint so concurrent requests cannot create two active attempts for the same user + case, or overspend the balance.
2. **Timer:** `secondsLeft = max(0, startedAt + durationSeconds - now)`. It is **wall-clock based**: it keeps running when the student leaves the page ("Leave exam" saves and exits; the attempt can be resumed from the case page or My Reports without using another token). The server is the source of truth for time; return `startedAt`, `durationSeconds` and `serverNow` so the client can render the countdown.
3. **Autosave:** the client saves `text` (≤4000 chars) and `impression` (≤600 chars) about 500 ms after typing. Only `active` attempts can be updated. Reject updates after time is up, allowing a small grace period (⚠️ Needs Confirmation: grace seconds, e.g. 5–10 s for network latency).
4. **Submit:**
   - Manual: requires a non-empty `impression` ("Add your clinical impression before submitting — it is marked separately."). If both fields are empty: "Write your report and clinical impression before submitting for marking."
   - **Time up:** the UI locks the fields and submits with `timedOut: true` (the impression may be empty).
   - The server marks the report (§5), creates a **Report** (`mode: "exam"`, `attemptId`, `startedAt`, `timedOut`), and sets the attempt to `status: "submitted"`, `reportId`, `submittedAt`, `timedOut`.
   - **Idempotent:** submitting an already-submitted attempt must return the existing report, not create a second one.
5. ⚠️ **Needs Confirmation:** should the server **auto-submit** attempts whose time ran out but were never submitted (e.g. the browser was closed)? Today such an attempt stays `active` with 0 seconds left, and the UI shows "Open attempt to submit" / "Time expired — submit your report for marking". A background job, or lazy submission on next read, is recommended.

---

## 3. Coach Mode drafts and submission
Source: `lib/store/reports.ts`, `CoachWorkspace.tsx`

- A **draft** holds the six section texts (`sections`), `caseId`, `createdAt` and `updatedAt`. A user may have several drafts per case. The UI opens, in order:
  - `?draft=<id>` when given and it belongs to this case;
  - otherwise the **most recently updated** draft for the case, unless `?new=1` (fresh attempt).
- **Autosave** about 700 ms after typing stops: create the draft on the first save, then update it. "Save Draft" requires at least one non-empty section on a new draft ("Write at least one section before saving a draft."). "Clear Report" empties the sections and **deletes** the draft.
- Section character limits: adequacy 600, alignment 600, bones 700, cartilage 600, softTissues 700, impression 500. The server should enforce these.
- **Submit:**
  - At least one section must contain text ("Complete at least one section before submitting for feedback.").
  - Apply `coachBlocker`.
  - Mark the report (§5) and create a Report (`mode: "coach"`, `sections`, `startedAt` = draft `createdAt` when resumed).
  - **Delete the draft.**
  - Prevent duplicate submission: accept an idempotency key, or submit by `draftId` and reject a second submit of the same draft.
- **Reports are immutable** ("Submitted reports are final and read-only"). A new attempt is always a **new** report.
- Users can delete **drafts** (My Reports). The UI does **not** delete submitted reports, although a `deleteReport` helper exists (⚠️ Needs Confirmation whether report deletion is allowed).

---

## 4. Report data recorded on submission
```
report = { id, userId, caseId, caseCode, caseTitle, region, mode,
           sections? (coach) | text?, impression? (exam),
           attemptId?, startedAt?, submittedAt (server now), timedOut?,
           feedback: FeedbackResult (see §5), sample? }
```
`caseCode`, `caseTitle` and `region` are **snapshotted**, so history still reads correctly if the case is later renamed or deleted.

---

## 5. Marking engine
Source: `lib/feedback/engine.ts` (`assessReport`). Engine id `demo-rules-v2`.

⚠️ **Needs Confirmation:** Phase 1 marking is a **deterministic rule engine**, not AI. Recommended: **port this engine to the server** (it is pure TypeScript with no browser dependencies) so marks are tamper-proof and the rubric is never sent to the browser. Replace it with an AI marker later behind the same `FeedbackResult` contract. Store `feedback.engine` so results from different engines can be told apart.

### 5.1 Inputs
- The case: `rubric[domain] = { maxPoints, keyPoints[] }` for the six domains (maxPoints sum to 100), `acceptedTerminology[]`, `relatedArticles[]`, `whyItMatters`.
- The report: Coach → `sections` per domain. Exam → `text` + `impression`.

### 5.2 Exam reports are split into sections
- If the REPORT text uses headings (Adequacy:, Alignment:, Bone(s):, Cartilage/Joints:, Soft tissue(s):, Impression/Conclusion:), the text is split into those sections (`structured = true`).
- Otherwise each domain "counts as addressed" when the whole text contains that domain's vocabulary.
- The impression = any "Impression:" section + the separate CLINICAL IMPRESSION field.

### 5.3 Per-domain score
```
addressed = section has ≥1 word
quality   = 0 if empty, else min(1, 0.4 + 0.15*min(hits,3) + (words≥10 ? 0.075 : 0) + (words≥20 ? 0.075 : 0))
            (hits = domain vocabulary keywords present)
covered   = rubric key points matched (≥60% of a key point's significant tokens found;
            stems/synonyms allowed). For "impression" only the impression text is searched;
            for other domains the whole report is searched.
coverage  = covered / keyPoints (or quality when there are no key points)
score     = addressed ? round(maxPoints * (0.7*coverage + 0.3*quality)) : 0
percent   = round(score / maxPoints * 100)
rating    = Not addressed | Excellent (≥85) | Very good (≥70) | Good (≥55) | Developing
```

### 5.4 Overall
```
score = wordCount == 0 ? 0 : min(100, Σ domain.score)
grade = HD "High Distinction" (≥85) | D "Distinction" (≥75) | C "Credit" (≥65)
        | P "Pass" (≥50) | N "Not yet competent"
```
Also produced:
- `termsUsed` / `termsMissed` from `acceptedTerminology`.
- `discouraged`: vague terms found ("shadow", "nothing abnormal", "looks fine", "looks normal", "x-ray is fine", "looks ok", "broken").
- `strengths` and `improvements` (up to 5 each).
- `recommendedArticles` (up to 3 KB slugs: weak domains' articles + "precise-language" when terminology is weak + the case's related articles).
- `summary` (a sentence built from score bands, the strongest and weakest section, and "Marked under examination conditions." for exam).
- `whyItMatters`: the case's `whyItMatters` when Bone or Soft tissue scored <50%, else `null`.
- Per domain: `comment`, `didWell`, `improve`, `suggestion`, `nextStep`, `article`.

Store the whole `FeedbackResult` with the report (JSON). The feedback page renders it as-is.

---

## 6. Purchases and payments (simulated today)
Source: `lib/store/account.ts`, `app/(onboarding)/checkout/CheckoutForm.tsx`, `app/components/ui/Purchase.tsx`

| Purchase | Today | Server behaviour required |
|---|---|---|
| **Plan** (`/checkout?plan=`) | If price > 0: record a payment (`item = plan name`, `amountAud`). Then set `user.plan = planId`, `user.planStartedAt = today` and redirect to Billing with `updated=1` | Create a payment intent/checkout session → on **confirmed payment** (webhook) record the Payment and activate the plan. Choosing `free` needs no payment |
| **Product** (top-up / Exam Elite) | Record a payment and add a **token grant** (`source: "top-up"` or `"exam-elite"`, `amount = product.tokens`, `label = product name`) | Same, granting tokens only after the payment is confirmed |

- Receipts get a number (today `DEMO-XXXXXX`). The Billing page lists payments (receipt, item, amount, date) and shows a receipt dialog.
- Prices always come from the **current pricing config** at purchase time. Store the amount actually charged on the payment.
- ⚠️ **Needs Confirmation:**
  - The payment provider (Stripe suggested).
  - GST/tax invoices.
  - Refunds (the Legal page contains a refund policy).
  - Whether buying a plan while one is active **extends** it or restarts it (today it **restarts** from today).
  - Whether downgrading to Free is allowed (the UI allows choosing Free in checkout).

---

## 7. Token ledger (Billing page)
The Billing page shows a ledger built from:
- the **plan allowance** entry (`+planAllowance`, dated `planStartedAt`);
- each **token grant** (`+amount`, label);
- each **exam attempt** (`-1`, "Examiner attempt — {case code}", plus "(in progress)" when active);

sorted newest first. The server should return these items, or the frontend can keep building the ledger from grants, attempts and entitlements.

---

## 8. Study Buddy referrals
Source: `lib/store/account.ts` (`inviteBuddy`, `simulateBuddyJoin`), `StudyBuddyTab.tsx`

- **Referral code:** today it is derived on the client as `WXR-{first 5 letters of name, uppercase}-{(user.id.length % 90) + 10}`, e.g. `WXR-RENSY-27`. The server should generate a **unique, persistent** code per user (keeping the format is optional).
- **Invite:** name (required) + valid email. Reject an email already invited by this user ("You've already invited this email address."). Creates a referral with `status: "invited"`. Today **no email is sent**.
- **Join (simulated by a button today):** when the invited person registers and buys an eligible pass (`semester` or `annual`):
  - the referral becomes `joined`, with `plan` and `joinedAt`;
  - the **referrer** receives a token grant of **+3** (`source: "referral"`, label "Study Buddy reward — {name} joined");
  - the **new student** should receive **+2** tokens (`NEW_STUDENT_REWARD`). ⚠️ **Not implemented in the frontend:** the +2 is only displayed.
- "Tokens earned from referrals" = sum of the referrer's `referral` grants.
- ⚠️ **Needs Confirmation:**
  - How a new user is linked to a referrer: referral code field at sign-up (not present in the UI), invite link, or matching the email.
  - Whether rewards are granted on sign-up or only on purchase.
  - Free-plan joins: today they set `joined` with **no reward**.
  - Abuse limits.
  - Sending real invite emails.

---

## 9. Contextual Coach (Coach Mode)
Source: `lib/coach.ts`

- The assistance ladder per section: **Question → Hint → Explanation → Knowledge Base**. All four are accessible as tabs and revealed on request. Content comes from:
  - generic guiding questions;
  - the case's `coachHints[domain]` (hint 1 = first hint, explanation adds hint 2 and a region checklist);
  - `explanations`;
  - a region checklist per body region;
  - KB article links (the domain article + the case's related articles, up to 3).
- **Terminology** returns glossary links per domain. **Check my section** returns a generic quality tip from the section's own text and **never** reveals the answer.
- **Free-text questions** are answered by keyword rules. Questions that ask for the diagnosis or answer (pattern in `diagnosisPattern`) get a polite **refusal** plus a method checklist.
- All calls go through `coachEngine` (async, ~700 ms simulated latency). This is the **integration point for a future AI coach**.
- ⚠️ **Needs Confirmation:** in Phase 1 the coach can stay client-side. If an AI coach is added, the server endpoint must receive `{ caseId, domain, stage | question | sectionText }` and return a `CoachMessage`. It must **never** return the diagnosis or write the report.
- Because `coachHints` steer students without revealing findings, they may be sent to the browser **only** for cases the student is entitled to open in Coach Mode. A server-side coach endpoint avoids exposing them at all.

---

## 10. Progress analytics and recommendations
Source: `lib/progress.ts` (pure functions over the user's submitted reports)

| Metric | Rule |
|---|---|
| totalReports | count of submitted reports |
| averageScore / bestScore / latestScore | over `feedback.score`, ordered by `submittedAt` |
| trend | average of the last 3 scores minus the average of the 3 before (null if insufficient) |
| streakDays | consecutive calendar days (UTC date of `submittedAt`) with ≥1 report, counting back from today, or yesterday if none today |
| casesCompleted | distinct `caseId` |
| coachReports / examReports / examAverage | by mode |
| domains | average `percent` per domain (missing = 0) |
| strengths | top 3 domains with average ≥70 |
| weaknesses | bottom 3 domains with average <75 |
| regions | average score and count per region, ascending |
| timeline | `{date, score, mode}` per report |

**Next case recommendation** (`recommendNextCase`):
1. Prefer cases the user can open.
2. Pick an unattempted case in the weakest region.
3. Else any unattempted case.
4. Else the lowest best-score case.
5. The feedback page excludes the current case.

Option A (simplest): keep these calculations on the frontend and return the full list of the user's reports (with feedback). Option B: provide `GET /me/progress` returning the same `ProgressSummary` shape. The frontend currently uses Option A.

---

## 11. Content management (admin)

- **Publish state:** every content item (case, article, glossary term, toolkit resource, testimonial) has `status: "published" | "draft"` (missing = published). **Students and the public only ever see published items.** Admins see everything.
- **Save as draft / Save & publish / Publish / Unpublish / Delete:** straightforward state changes. Deleting a case does **not** delete users' reports (they hold snapshots).
- **Restore defaults:** resets a collection to the shipped seed content. ⚠️ **Needs Confirmation:** keep this in production? It is destructive and probably demo-only.
- **IDs and slugs:**
  - Cases use `id` (e.g. `elbow-001`, generated from the title for new cases) plus a human `code` (e.g. `WXR-ELB-001`).
  - Articles and glossary terms use a `slug` generated from the title (lowercase, hyphenated, max 60 chars, suffixed if taken).
  - Articles additionally have a permanent, unique **KB ID** that cannot be changed after creation.
- **Unique fields:** KB ID (articles), term (glossary), title (toolkit), case code (⚠️ the frontend does not enforce uniqueness of the case code; recommended).
- **Case save:** `caseType` is derived: `series` if more than one view, else `single`.
- **Case attribution:** `contributorId` and `reviewerId` reference members. They are optional, but **must differ** ("Contributor and reviewer must be different members — the review has to be independent."). Student pages show each member's name, post-nominals and **current** designation.
- **Knowledge Base spreadsheet import** (demo today: the file is never read; 9 sample rows are used):
  - Rows are matched to articles by **KB ID** (case-insensitive).
  - **Validation:**
    - KB ID and title are required.
    - Region must be one of `Spine, Chest, Upper Limb, Lower Limb, Pelvis & Hip, General`.
    - Knowledge type must be one of `Concept, Anatomy, Reporting Skill, Image Assessment, Pathology, Pitfall`.
    - Exam relevance must be `High | Medium | Low`.
    - Learning Objective is required.
  - **Row status:**
    - `error` — validation failed;
    - `new` — no matching KB ID;
    - `update` — any of title, category, region, knowledgeType, examRelevance or readTime differs;
    - `unchanged` — otherwise.
  - **Apply:**
    - updates overwrite those six fields;
    - new rows create articles (blank template + row fields) as **drafts** when the admin keeps the default option checked, or published otherwise;
    - error rows are skipped.
  - Record the last import (time, file, added, updated, skipped).
  - Expected columns: KB ID, Title, Category, Region, Knowledge Type, Exam Relevance, Read Time, Summary, Learning Objective.
  - ⚠️ **Needs Confirmation:** real parsing of `.xlsx/.xls/.csv`, the maximum file size, the full column set, and whether Google Sheets sync is required.
- **Pricing edits** apply immediately to the pricing page, checkout and entitlement calculations. Existing payments keep the amount actually paid.

## 12. Members, faculty and designations
- **Suspension:** an admin can suspend or reactivate any member except themselves. A suspended user is blocked from the app ("Your account is suspended", with Contact support / Log out). The server must reject their API calls (except logout) and should refuse login, or return a specific "suspended" error the UI can show.
- **Faculty members** (role `educator` in the member registry) can be created by admins, with name, email (unique, valid), post-nominals and an optional designation. Name and email are editable only for these faculty records; sign-in accounts own their own name and email.
- **Designations:** `gold-standard-contributor | senior-clinical-reviewer | educational-advisor` or none, plus a `founding` flag (only meaningful with a designation; shown as "Founding {designation}"). Students cannot hold designations. Changing a designation immediately changes how the member is credited on every case.
- The contributor/reviewer pickers list **non-student, active** members (plus the currently selected one). Members whose designation matches the field (contributor → Gold Standard Contributor, reviewer → Senior Clinical Reviewer) are listed first.
- **Last active:** the frontend updates `lastActiveAt` when a signed-in member uses the app (throttled to once an hour). The server can update it on authenticated requests.
- **Notifications** (settings `practiceReminders`, `newCases`, `weeklySummary`, plus `feedbackReady`, which is stored but has no toggle): ⚠️ **Needs Confirmation.** No emails are sent today. If required, they need scheduled jobs and an email provider.

## 13. Learning activity and saved items
- **Saved:** students can save and unsave KB articles and glossary terms (toggle). Saved lists are ordered newest first.
- **Activity:** opening a KB article, a glossary term or a toolkit download records `{kind: article|glossary|toolkit, ref, label, at}`.
  - If the most recent event has the same kind and ref, it is **not** recorded again.
  - Otherwise any older entry for the same item is removed, so it moves to the top.
  - The list is **capped at 30** events.
  - It is shown on the dashboard and the Progress page.

## 14. Authentication workflows
- **Register:**
  - Normalise the email (trim, lowercase); it must be unique. Password ≥8 characters.
  - Account type `student | educator | professional`, plus the type-specific fields (see PROJECT_FEATURES §2). The institution must be one of the listed institutions for student and educator.
  - Create the user with role `student`, plan `free`, `planStartedAt = null`, and default settings.
  - Do **not** auto-login: the UI redirects to `/login?registered=1`.
- **Login:** generic error "Incorrect email or password." for both an unknown email and a wrong password. Return the user profile; establish the session.
- **Forgot / reset password** (must change from the demo):
  - Always respond with a neutral message, so emails can't be enumerated.
  - Email a single-use, expiring reset link.
  - The reset page sets the new password (≥8, confirmed) **with the token**.
  - Invalidate other sessions on reset (recommended).
- **Change password** from Settings links to the reset page. ⚠️ **Needs Confirmation:** a proper "current password + new password" form may be wanted for signed-in users.
- **Logout:** destroy the session.
