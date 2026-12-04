# Database Requirements

These entities are inferred from the frontend's TypeScript types (`lib/**/*.ts`). Field names follow the frontend (camelCase). Use snake_case columns if preferred, but the **API should return the camelCase names** listed here. Types are logical types; choose the physical types for your database. The `.env` suggests **PostgreSQL** (⚠️ Needs Confirmation).

Legend: **PK** primary key · **FK** foreign key · **req** required · **opt** optional · **uniq** unique.

---

## 1. Entity overview

```mermaid
erDiagram
  USER ||--o| USER_SETTINGS : has
  USER ||--o{ COACH_DRAFT : writes
  USER ||--o{ EXAM_ATTEMPT : starts
  USER ||--o{ REPORT : submits
  USER ||--o{ PAYMENT : makes
  USER ||--o{ TOKEN_GRANT : receives
  USER ||--o{ REFERRAL : invites
  USER ||--o{ SAVED_ITEM : saves
  USER ||--o{ LEARNING_EVENT : records
  USER ||--o{ PASSWORD_RESET_TOKEN : requests
  CASE ||--o{ CASE_VIEW : has
  CASE ||--o{ COACH_DRAFT : for
  CASE ||--o{ EXAM_ATTEMPT : for
  CASE ||--o{ REPORT : for
  USER ||--o{ CASE : "contributes (contributorId)"
  USER ||--o{ CASE : "reviews (reviewerId)"
  EXAM_ATTEMPT ||--o| REPORT : "produces"
  PAYMENT ||--o| TOKEN_GRANT : "funds"
  PLAN ||--o{ USER : "current plan"
  PRODUCT ||--o{ PAYMENT : "purchased as"
  KB_ARTICLE }o--o{ CASE : "relatedCases"
  KB_ARTICLE }o--o{ GLOSSARY_TERM : "relatedGlossary"
  KB_ARTICLE }o--o{ KB_ARTICLE : "relatedArticles"
  GLOSSARY_TERM }o--o{ GLOSSARY_TERM : "relatedTerms"
```

Many "related" lists are stored as **arrays of slugs/ids** in the frontend. You may keep them as JSON/array columns or normalise them into join tables. Join tables are recommended if referential integrity matters; arrays are simpler and match the current UI exactly.

---

## 2. Users and accounts

### 2.1 `users`
Merges today's two stores: login accounts (`lib/auth/store.ts`) and the admin member registry (`lib/store/users.ts`).

| Field | Type | Req | Notes |
|---|---|---|---|
| id | string/uuid **PK** | req | |
| email | string **uniq** | req | Stored lowercased and trimmed |
| passwordHash | string | opt | Null for faculty-only records (⚠️ Needs Confirmation). Use bcrypt/argon2 |
| name | string | req | e.g. "Dr. Samantha Reyes" |
| role | enum | req | `student` \| `admin` \| `educator` (faculty record) |
| accountType | enum | req | `student` \| `educator` \| `professional` (profile branch) |
| profession | string | opt | Field of study / role / profession, depending on account type |
| institution | string | opt | From the institutions list for student/educator; free text "workplace" for professional |
| studyYear | string | opt | "1"–"5", "Postgraduate", "Other" or free text |
| experience | string | opt | Present in the type, empty in the UI (legacy onboarding) |
| goal | string | opt | Present in the type, empty in the UI (legacy onboarding) |
| plan | enum **FK → plans.id** | req | `free` \| `semester` \| `annual`; default `free` |
| planStartedAt | date | opt | Null on free; set on plan activation |
| status | enum | req | `active` \| `suspended`; default `active` |
| credentials | string | opt | Post-nominals, e.g. "BMedSc (Hons), DACBR" |
| designation | enum | opt | `gold-standard-contributor` \| `senior-clinical-reviewer` \| `educational-advisor`; never for `student` |
| founding | boolean | opt | Only meaningful when `designation` is set |
| referralCode | string **uniq** | opt | Generated per student (see BUSINESS_LOGIC §8) |
| referredByUserId | **FK → users.id** | opt | ⚠️ Needs Confirmation (no UI captures this yet) |
| createdAt (`joinedAt` in the admin UI) | timestamp | req | |
| lastActiveAt | timestamp | opt | Updated on activity (throttled) |
| updatedAt | timestamp | req | |

`onboarded` exists on the frontend `SessionUser` type but is always `true`; it can be returned as a constant.

### 2.2 `user_settings` (1:1 with users)
Source: `lib/store/settings.ts`

| Field | Type | Default | Notes |
|---|---|---|---|
| userId | **PK/FK → users.id** | | |
| defaultMode | enum `coach`\|`exam` | `coach` | |
| coachGuidance | boolean | true | Coach panel on by default |
| dailyGoal | int (1–3) | 2 | Preferences tab |
| practiceReminders | boolean | true | Notification preference |
| feedbackReady | boolean | true | Stored, no UI toggle yet |
| newCases | boolean | true | |
| weeklySummary | boolean | false | |
| reducedMotion | boolean | false | |
| studyGoal | string | "" | One of: "Build reporting confidence", "Prepare for placement", "Prepare for exams / OSCEs", "Maintain professional skills" |
| learningObjectives | string[] | [] | Any of: "Report systematically using AABCS", "Use precise radiographic terminology", "Write concise clinical impressions", "Recognise subtle soft-tissue signs", "Improve accuracy under time pressure", "Assess technical adequacy" |
| focusRegions | string[] | [] | Body regions: Elbow, Knee, Wrist, Chest, Ankle, Shoulder |
| examDate | date string | "" | Optional |

### 2.3 `password_reset_tokens`
| Field | Type | Notes |
|---|---|---|
| id | PK | |
| userId | FK → users.id | |
| tokenHash | string | Store a hash, not the raw token |
| expiresAt | timestamp | e.g. 1 hour |
| usedAt | timestamp | opt; single use |

### 2.4 `sessions` (if using DB sessions)
Standard session or refresh-token table (userId, token hash, expiresAt, userAgent, createdAt). Not needed with stateless JWTs, but revocation on password reset or suspension is easier with it.

---

## 3. Commerce

### 3.1 `plans` (admin-editable pricing; 3 fixed rows)
Source: `lib/plans.ts` + `lib/store/pricing.ts`

| Field | Type | Notes |
|---|---|---|
| id | enum **PK** | `free`, `semester`, `annual` (fixed) |
| name | string | "Free Access", "Semester Pass", "Professional Annual" |
| priceAud | decimal(10,2) | free is always 0 |
| durationDays | int, nullable | null for free; 120 / 365 by default |
| examinerAttempts | int ≥0 | 0 / 3 / 5 |
| fullLibrary | boolean | false / true / true (not admin-editable) |
| summary | text | Card description |
| features | string[] | Bullets shown on pricing cards |
| updatedAt, updatedBy | timestamp, FK users | Audit (recommended) |

Derived for the UI (can be computed server- or client-side): `price` ("AUD $99"/"$0") and `period` ("120 days", "1 year", "Elbow + Knee cases").

### 3.2 `products` (4 fixed rows)
| Field | Type | Notes |
|---|---|---|
| id | enum **PK** | `topup-1`, `topup-3`, `topup-5`, `exam-elite` |
| name | string | "Examiner Top-Up · 1 attempt", …, "Exam Elite™" |
| priceAud | decimal | 29 / 79 / 119 / 499 by default |
| tokens | int ≥1 | 1 / 3 / 5 / 50 |
| description | string | Fixed text in `lib/plans.ts` |
| expires | boolean | false for all |

### 3.3 `payments`
Source: `Payment` in `lib/store/account.ts`

| Field | Type | Req | Notes |
|---|---|---|---|
| id | PK | req | |
| userId | FK → users.id | req | |
| receipt | string **uniq** | req | Receipt/invoice number shown to the user |
| item | string | req | Snapshot of the plan/product name |
| itemType | enum `plan`\|`product` | req | Recommended addition |
| itemId | string | req | planId or productId (recommended addition) |
| amountAud | decimal | req | Amount actually charged |
| status | enum | req | `pending` \| `paid` \| `failed` \| `refunded` (recommended; the frontend only shows completed payments) |
| providerRef | string | opt | e.g. Stripe payment intent/session id |
| createdAt | timestamp | req | |
| sample | boolean | opt | Demo history flag |

### 3.4 `token_grants`
Source: `TokenGrant`

| Field | Type | Notes |
|---|---|---|
| id | PK | |
| userId | FK → users.id | |
| source | enum | `top-up` \| `exam-elite` \| `referral` (+ `plan` if adopting the BUSINESS_LOGIC §1.2 recommendation, + `admin` for manual adjustments, optional) |
| amount | int | positive |
| label | string | e.g. "Examiner Top-Up · 3 attempts", "Study Buddy reward — Alex joined" |
| paymentId | FK → payments.id, opt | for purchases |
| referralId | FK → referrals.id, opt | for referral rewards |
| createdAt | timestamp | |
| sample | boolean, opt | |

---

## 4. Practice and assessment

### 4.1 `exam_attempts`
Source: `ExamAttempt`

| Field | Type | Req | Notes |
|---|---|---|---|
| id | PK | req | Appears in URL `?attempt=` |
| userId | FK → users.id | req | |
| caseId | FK → cases.id | req | |
| status | enum `active`\|`submitted` | req | |
| startedAt | timestamp | req | Server time |
| durationSeconds | int | req | `case.examMinutes * 60` at start |
| text | text (≤4000) | req | Autosaved REPORT |
| impression | text (≤600) | req | Autosaved CLINICAL IMPRESSION |
| reportId | FK → reports.id | opt | Set on submit |
| submittedAt | timestamp | opt | |
| timedOut | boolean | opt | |
| sample | boolean | opt | |

**Constraint:** at most **one `active` attempt per (userId, caseId)**, e.g. a partial unique index. Every row consumes one token.

### 4.2 `coach_drafts`
Source: `DraftRecord`

| Field | Type | Notes |
|---|---|---|
| id | PK | Appears in URL `?draft=` |
| userId | FK → users.id | |
| caseId | FK → cases.id | |
| mode | constant `coach` | |
| sections | JSON `{adequacy?, alignment?, bones?, cartilage?, softTissues?, impression?}` | Strings with per-section limits 600/600/700/600/700/500 |
| createdAt, updatedAt | timestamp | |
| sample | boolean, opt | |

### 4.3 `reports` (immutable once created)
Source: `ReportRecord`

| Field | Type | Req | Notes |
|---|---|---|---|
| id | PK | req | Appears in URL `?report=` |
| userId | FK → users.id | req | |
| caseId | FK → cases.id (nullable or soft FK) | req | Keep the report if the case is deleted |
| caseCode, caseTitle, region | string | req | **Snapshots** at submission |
| mode | enum `coach`\|`exam` | req | |
| sections | JSON | opt | Coach |
| text, impression | text | opt | Exam |
| attemptId | FK → exam_attempts.id | opt | Exam |
| startedAt | timestamp | opt | |
| submittedAt | timestamp | req | Server time |
| timedOut | boolean | opt | |
| feedback | JSON (`FeedbackResult`) | req | See below |
| score | int 0–100 | req | Denormalised from `feedback.score` for filtering/sorting (recommended) |
| sample | boolean | opt | |

`FeedbackResult` JSON (keep it as one document; it is rendered as-is):
```
{ engine, score, grade: "HD"|"D"|"C"|"P"|"N", gradeLabel, summary, wordCount,
  domains: [{ key, title, score, max, percent, rating, comment, covered[], missed[],
              didWell[], improve[], suggestion, nextStep, article }],
  termsUsed[], termsMissed[], discouraged[], strengths[], improvements[],
  recommendedArticles[], whyItMatters: {missedFinding, clinicalImpact, remediationTip} | null }
```
`rating` values: `Excellent`, `Very good`, `Good`, `Developing`, `Not addressed`.

---

## 5. Learning (per user)

### 5.1 `saved_items`
| Field | Type | Notes |
|---|---|---|
| userId | FK → users.id | |
| kind | enum `article`\|`glossary` | |
| ref | string | Article slug or glossary slug |
| createdAt | timestamp | Lists are ordered newest first |
| **PK/uniq** | (userId, kind, ref) | |

### 5.2 `learning_events`
| Field | Type | Notes |
|---|---|---|
| id | PK | |
| userId | FK | |
| kind | enum `article`\|`glossary`\|`toolkit` | |
| ref | string | slug or toolkit id |
| label | string | Title at the time |
| at | timestamp | |
| sample | boolean, opt | |

Keep only the latest 30 per user, de-duplicated by (kind, ref); see BUSINESS_LOGIC §13.

### 5.3 `referrals`
Source: `Referral`

| Field | Type | Notes |
|---|---|---|
| id | PK | |
| referrerUserId | FK → users.id | |
| name | string | |
| email | string | Unique per referrer (case-insensitive) |
| status | enum `invited`\|`joined` | |
| plan | enum plan id | opt, plan the buddy joined with |
| referredUserId | FK → users.id | opt, once joined (recommended addition) |
| createdAt, joinedAt | timestamp | |
| sample | boolean, opt | |

---

## 6. Content

All content entities share `status` (`published` \| `draft`; treat null as published), plus `createdAt`, `updatedAt` and optionally `updatedBy`.

### 6.1 `cases`
Source: `CaseItem` in `lib/demo-data.ts` (8 seed cases)

| Field | Type | Req | Notes |
|---|---|---|---|
| id | string **PK** | req | URL id, e.g. `elbow-001` |
| code | string (uniq recommended) | req | e.g. `WXR-ELB-001` |
| title | string | req | Must not reveal the diagnosis |
| subtitle | string | req | Presenting complaint |
| region | enum | req | `Elbow`, `Knee`, `Wrist`, `Chest`, `Ankle`, `Shoulder` |
| modality | constant `X-Ray` | req | |
| examination | string | opt | e.g. "Right elbow radiographs — AP and lateral" |
| pathology | string | opt | **Hidden from students** |
| difficulty | enum | req | `Beginner`, `Intermediate`, `Advanced` |
| caseType | enum `single`\|`series` | req | Derived from the number of views |
| access | enum `free`\|`premium` | req | |
| modes | enum[] | req | `coach`, `exam` |
| examMinutes | int | req | Examiner timer |
| averageCompletionMinutes | int | req | "~12 min" |
| targetProfessions | enum[] | req | `Radiography`, `Chiropractic`, `Podiatry`, `Medical` |
| presentingQuestion | text | req | |
| reportingTask | text | opt | |
| learningObjectives | string[] | opt | |
| patient | JSON `{age:int, gender:"Male"\|"Female", clinicalHistory, indication, referrer}` | req | `clinicalHistory` required in admin |
| goldStandard | JSON `{sections: {adequacy, alignment, bones, cartilage, softTissues, impression}, author}` | req | **Restricted** (see ROLES §4) |
| rubric | JSON `{[domain]: {maxPoints:int, keyPoints:string[]}}` | req | **Admin only**; maxPoints should total 100 |
| acceptedTerminology | string[] | opt | Admin only |
| coachHints | JSON `{[domain]: string[]}` | opt | Restricted |
| relatedArticles | string[] (article slugs) | opt | |
| whyItMatters | JSON `{missedFinding, clinicalImpact, remediationTip}` | opt | Restricted |
| featured | boolean | opt | |
| contributorId | FK → users.id, nullable | opt | Gold Standard contributor |
| reviewerId | FK → users.id, nullable | opt | Must differ from contributorId |
| status | enum | req | |

### 6.2 `case_views`
(or a JSON array `views` on `cases`, as the frontend uses)

| Field | Type | Notes |
|---|---|---|
| id | PK | |
| caseId | FK → cases.id | |
| position | int | Order shown in the viewer |
| label | string | e.g. "AP", "Lateral", "Weight-bearing AP" |
| imageUrl | string | opt; the frontend field is `image` (a placeholder is shown when absent) |

### 6.3 `kb_articles`
Source: `KnowledgeArticle` in `lib/content/knowledge-base.ts` (12 seed articles)

| Field | Type | Req | Notes |
|---|---|---|---|
| id | PK | req | Internal |
| kbId | string **uniq**, immutable | req | e.g. `KB-AGE-012` |
| slug | string **uniq** | req | URL `/knowledge-base/[slug]` |
| title, cardTitle | string | req | |
| category | string | req | Free text (e.g. "Anatomy & Alignment") |
| subcategory | string | opt | |
| region | enum | req | `Spine`, `Chest`, `Upper Limb`, `Lower Limb`, `Pelvis & Hip`, `General` |
| knowledgeType | enum | req | `Concept`, `Anatomy`, `Reporting Skill`, `Image Assessment`, `Pathology`, `Pitfall` |
| examRelevance | enum | req | `High`, `Medium`, `Low` |
| summary | string | req | Card text |
| description | text | req | Introduction |
| readTime | string | opt | "6 min read" |
| image, imageAlt | string | opt | URL + alt text |
| keywords, keyTerms | string[] | opt | Search |
| learningObjective | string[] | req | |
| coreConcept | text | req | |
| definition | text | opt | |
| causes | JSON `{intro, points[]}` | opt | |
| normalAppearance | string[] | opt | |
| regionInfo | JSON `[{region, points[]}]` | opt | |
| comparison | JSON `{title, leftLabel, rightLabel, rows:[{feature,left,right}]}` | opt | |
| assessment | JSON `[{title, detail}]` | opt | |
| reportingExamples | JSON `[{label, text}]` | opt | |
| commonErrors | string[] | opt | |
| pearl, practice | text | opt | |
| keyPoints | string[] | opt | Legacy "Key Concepts" |
| sections | JSON `[{title, description, example, takeaway}]` | opt | Legacy concept cards |
| relatedCases | string[] case ids | opt | |
| relatedArticles | string[] slugs/KB IDs | opt | |
| relatedGlossary | string[] glossary slugs | opt | |
| references | JSON `[{title, author?, year?, url?, example?}]` | opt | |
| ai | JSON `{teachingFocus, feedbackTemplate, reviewNotes}` | opt | **Admin only** |
| demo | boolean | opt | Placeholder content flag (shows a "Demo content" badge) |
| status | enum | req | |

### 6.4 `kb_import_jobs` (optional, for the spreadsheet import)
| Field | Type | Notes |
|---|---|---|
| id | PK | |
| fileName | string | |
| fileUrl | string | opt, stored upload |
| status | enum `previewed`\|`applied`\|`failed` | |
| added, updated, skipped, unchanged | int | Summary shown as "Last spreadsheet import" |
| asDrafts | boolean | |
| rows | JSON | Analysed rows (for preview/audit) |
| createdBy | FK users | |
| createdAt, appliedAt | timestamp | |

### 6.5 `glossary_terms`
Source: `GlossaryTerm` in `lib/content/glossary.ts` (51 seed terms)

| Field | Type | Req | Notes |
|---|---|---|---|
| slug | string **PK/uniq** | req | URL `/glossary/[slug]` |
| term | string **uniq** | req | |
| category | enum | req | `Anatomy`, `Pathology`, `Measurements`, `Lines of Mensuration`, `Reporting Terms`, `Imaging Technique`, `Positioning`, `Descriptive Terminology` |
| bodyRegion | enum | req | `Axial`, `Upper Limb`, `Lower Limb`, `Spine`, `Pelvis`, `Paediatric`, `General` |
| definition | text | req | |
| reportingExample | text | opt | Newline-separated examples |
| preferredAlternatives | string[] | opt | Wording to use |
| avoidUsing | string[] | opt | Wording to avoid |
| relatedTerms | string[] slugs | opt | |
| clinicalPearl | text | opt | |
| searchSynonyms | string[] | opt | Search only |
| status | enum | req | |

### 6.6 `toolkit_resources`
Source: `ToolkitResource` in `lib/content/toolkit.ts` (32 seed rows)

| Field | Type | Req | Notes |
|---|---|---|---|
| id | string **PK** | req | e.g. `chest-reporting-checklist` |
| title | string **uniq** | req | |
| category | enum | req | `Axial`, `Upper Limb`, `Lower Limb`, `Paediatric`, `Special Examinations`, `Fracture` |
| pdf | string | req | Path or URL of the client's PDF (today `/toolkit/{id}.pdf`) |
| pdfStatus | enum `placeholder`\|`ready` | req | Download is only enabled when `ready` |
| thumbnail | string | opt | Image URL |
| status | enum | req | |

### 6.7 `testimonials`
Source: `Testimonial` (3 seed rows)

| Field | Type | Req | Notes |
|---|---|---|---|
| id | PK | req | |
| quote | text | req | |
| name | string | req | "first name and initial" |
| course | string | opt | e.g. "Bachelor of Radiography" |
| rating | int 1–5 | opt | |
| status | enum | req | Only `published` appear on the home page |
| submittedByUserId | FK users | opt | ⚠️ Needs Confirmation (no submission UI) |

### 6.8 Reference lists
| List | Values | Suggested storage |
|---|---|---|
| Institutions (`lib/institutions.ts`) | 18 named institutions + "Institution not listed" | Table `institutions(name, sortOrder, active)` or a config constant |
| Professions (sign-up) | Chiropractic, Dental, Medical, Nursing, Occupational Therapy, Optometry, Physiotherapy, Podiatry, Radiography / Medical Imaging, Sonography | Constant |
| Designations (`lib/faculty.ts`) | gold-standard-contributor, senior-clinical-reviewer, educational-advisor (labels, plural labels, descriptions) | Enum + constant labels |
| Report domains | adequacy, alignment, bones, cartilage, softTissues, impression | Enum |

---

## 7. Optional: support messages
⚠️ Needs Confirmation. If the contact form posts to the API: `support_messages(id, name, email, topic, message, userId?, createdAt, status)`. Topics are listed in PROJECT_FEATURES §1.

## 8. Seed data to migrate
Load these from the frontend source files as the initial database content. Keep ids, slugs and codes identical so existing URLs and cross-references keep working.
- **Cases:** `lib/demo-data.ts` (8 cases, with contributor/reviewer ids).
- **KB articles:** `lib/content/knowledge-base.ts` + `knowledge-base-demo.ts` (12).
- **Glossary terms:** `lib/content/glossary.ts` (51).
- **Toolkit:** `lib/content/toolkit.ts` (32).
- **Testimonials:** `lib/content/testimonials.ts` (3).
- **Plans and products:** `lib/plans.ts`.
- **Faculty members:** `lib/store/users.ts` (`facultySeed`, 9) and the demo users.
- **Sample history** for demo accounts: `lib/seed.ts` (reports flagged `sample: true`). ⚠️ Needs Confirmation whether to seed this in production.
