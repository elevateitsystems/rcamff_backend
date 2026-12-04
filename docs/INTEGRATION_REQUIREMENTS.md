# Integration Requirements

What the existing frontend expects from the backend, and how the two will be connected. The frontend developer will replace the `localStorage` store functions with API calls. The backend developer must provide endpoints that **preserve these contracts**.

---

## 1. Integration seam: store function → endpoint

Every data access in the UI goes through these functions. Replacing their bodies with API calls (keeping their signatures where practical) is the planned integration path.

### 1.1 Auth — `lib/auth/store.ts`
| Function / hook | Current behaviour | Endpoint |
|---|---|---|
| `useAuthState()` → `{user, ready}` | Reads the session + accounts from storage | `GET /auth/me` (A4) on app load; `ready` = request settled |
| `login(email, password)` → `AuthResult` | Verifies the hash locally | `POST /auth/login` (A2) |
| `register(input)` → `AuthResult` | Adds an account locally | `POST /auth/register` (A1) |
| `logout()` | Removes the session key | `POST /auth/logout` (A3) |
| `updateUser(userId, changes)` | Profile edits and plan changes | `PATCH /me` (U1). Plan changes go through checkout (P4/P6) instead |
| `resetPassword(email, password)` | Demo reset | `POST /auth/reset-password` (A6) with a token |
| `accountExists(email)` | Demo lookup | `POST /auth/forgot-password` (A5); always neutral |

`AuthResult` = `{ ok: true, user } | { ok: false, error }`. API errors should map to `error = error.message`.

### 1.2 Practice and progress — `lib/store/reports.ts`, `lib/store/account.ts`
| Function / hook | Endpoint |
|---|---|
| `useReports(userId)`, `readReports` | `GET /me/reports` (R2) |
| `useReport(userId, reportId)` | `GET /me/reports/{id}` (R3) |
| `saveReport(userId, report)` + `assessReport(case, content)` | **Replaced by** `POST /me/reports/coach` (R1) / `POST /me/exam-attempts/{id}/submit` (E5). Marking moves to the server |
| `deleteReport` | Not used by the UI (⚠️ confirm before exposing) |
| `useDrafts`, `readDrafts`, `readDraft`, `latestDraftFor` | `GET /me/drafts` (D1); `latestDraftFor` stays client-side |
| `saveDraft(userId, {id?, caseId, sections})` → id | `POST /me/drafts` (D2) or `PATCH /me/drafts/{id}` (D3) |
| `deleteDraft` | `DELETE /me/drafts/{id}` (D4) |
| `useAccount(userId)` → `{grants, payments, attempts, referrals}` | `GET /me/billing` (P3) + `GET /me/referrals` (B1) + `GET /me/exam-attempts` (E2) |
| `useEntitlements(user)` | `GET /me/entitlements` (P2) |
| `recordPayment`, `purchaseProduct` | `POST /checkout/plan` (P4), `POST /checkout/product` (P5) |
| `startExamAttempt(userId, caseId, durationSeconds, planAllowance)` | `POST /me/exam-attempts` (E1). The server decides duration and balance |
| `readAttempt` | `GET /me/exam-attempts/{id}` (E3) |
| `updateAttempt` | `PATCH /me/exam-attempts/{id}` (E4) |
| `completeAttempt` | Part of E5 |
| `inviteBuddy`, `simulateBuddyJoin` | `POST /me/referrals` (B2), demo B3 |

### 1.3 Personal learning and settings — `lib/store/learning.ts`, `lib/store/settings.ts`
| Function / hook | Endpoint |
|---|---|
| `useLearning(userId)` | `GET /me/learning` (U4) |
| `toggleSaved(userId, kind, slug)` | `PUT` / `DELETE /me/saved/{kind}/{slug}` (U5) |
| `recordLearning(userId, event)` | `POST /me/learning-events` (U6), fire-and-forget |
| `useSettings(userId)` | `GET /me/settings` (U2) |
| `saveSettings(userId, settings)` | `PUT /me/settings` (U3) |

### 1.4 Content and pricing — `lib/store/content.ts`, `lib/store/pricing.ts`, `lib/store/users.ts`
| Function / hook | Student/public endpoint | Admin endpoint |
|---|---|---|
| `usePublished("cases")`, `usePublishedCase(id)` | C1, C2 | — |
| `usePublished("articles"\|"glossary"\|"toolkit"\|"testimonials")` | K1, G1, T1, S1 | — |
| `useCollection(name)` (admin: all, incl. drafts) | — | `GET /admin/{collection}` (M1) |
| `saveCollection(name, items)` (writes the **whole** collection) | — | **Replace with per-item calls:** M3/M4/M5/M6. The admin manager knows which item changed |
| `resetCollection(name)` | — | M7 (⚠️) |
| `usePricing()`, `readPricing()` | P1 | — |
| `useStoredPricing()`, `savePricing()`, `resetPricing()` | — | PR1, PR2, PR3 |
| `useUsers()`, `readUsers()` | (public attribution via C1/C2) | UM1 |
| `saveUsers(users)` (suspend/reactivate) | — | UM4 |
| `createMember`, `updateMember` | — | UM2, UM3 |
| `registerActivity(user)` (last active) | — | Server-side on authenticated requests; remove the client call |
| `fileToDataUrl` (`lib/image.ts`) | — | Upload via F1, store the returned URL |
| `KbSpreadsheetImport` (`analyseRows`, `applyImport` in `lib/content/kb-import-demo.ts`) | — | I1, I2, I3 |

### 1.5 Pure logic that can stay in the frontend
These are pure functions over API data. They can keep running in the browser, or move server-side for consistency (R4):
- `lib/progress.ts`: `summariseProgress`, `recommendNextCase`, `bestScoreFor`.
- `lib/entitlements.ts`: the blockers, for **display only** (the server enforces them).
- `lib/content/glossary.ts`: search helpers (client-side search over published terms).
- `lib/coach.ts`: Phase 1 coach content (until an AI endpoint exists).

**`lib/feedback/engine.ts` must move to the server** (marking + hidden rubric).

---

## 2. `localStorage` keys that become server data

| Key pattern | Contents | Becomes |
|---|---|---|
| `wxr:auth:accounts` | Accounts (+ salted hashes) | `users` |
| `wxr:auth:session` | `{userId}` | Server session cookie/token |
| `wxr:users` | Member registry (status, designation, credentials, activity) | `users` |
| `wxr:v2:{userId}:reports` | Submitted reports | `reports` |
| `wxr:v2:{userId}:drafts` | Coach drafts | `coach_drafts` |
| `wxr:v2:{userId}:account` | grants, payments, attempts, referrals | `token_grants`, `payments`, `exam_attempts`, `referrals` |
| `wxr:v2:{userId}:learning` | saved items, activity | `saved_items`, `learning_events` |
| `wxr:v2:{userId}:settings` | settings | `user_settings` |
| `wxr:content:v2:cases`, `…:articles:v2`, `…:glossary:v2`, `…:toolkit:v2`, `…:testimonials` | Admin-edited content | `cases`, `kb_articles`, `glossary_terms`, `toolkit_resources`, `testimonials` |
| `wxr:pricing:v1` | Pricing overrides | `plans`, `products` |
| `wxr:kb:last-import` | Last KB import summary | `kb_import_jobs` |

> **Migrating existing browser data** (demo users' local reports) is **not** required: nothing in Phase 1 is real user data. ⚠️ Needs Confirmation.

---

## 3. Authentication and session expectations

1. **Session transport** (recommended): an HttpOnly, Secure, SameSite=Lax cookie on the same site as the frontend. The frontend can then call the API with `credentials: "include"` and never touches tokens. If you use a separate API domain, configure CORS with credentials for the frontend origin only.
2. **`GET /auth/me`** is called once on app load; the result feeds `AuthProvider`. While it is loading, protected pages render a blank "pending" state (`RequireAuth`).
3. **401 on any API call** → the frontend clears the user and redirects to `/login?redirectTo=<current path>`. After login it returns to `redirectTo` if it is a safe relative path (starts with `/`, not `//`).
4. **403 `ACCOUNT_SUSPENDED`** → the frontend shows the suspended screen (Contact support / Log out).
5. **Roles:** `user.role` drives navigation (student vs admin menus), the home page and the logo link. Admin API routes must still enforce the role.
6. **Logout:** call A3, then navigate to `/` (the frontend already avoids bouncing to `/login` during sign-out).
7. **Guest-only pages** (`/login`, `/signup`, `/forgot-password`) redirect signed-in users. `/reset-password` stays reachable from Settings → "Change password" (⚠️ see A7).

---

## 4. Data contract rules

- **Exact enum strings** (the UI compares them literally):
  - roles: `student`/`admin`/`educator`;
  - account types: `student`/`educator`/`professional`;
  - plans: `free`/`semester`/`annual`;
  - products: `topup-1`/`topup-3`/`topup-5`/`exam-elite`;
  - modes: `coach`/`exam`;
  - domains: `adequacy`/`alignment`/`bones`/`cartilage`/`softTissues`/`impression`;
  - grades: `HD`/`D`/`C`/`P`/`N`;
  - ratings: `Excellent`/`Very good`/`Good`/`Developing`/`Not addressed`;
  - status: `published`/`draft`, `active`/`suspended`, `active`/`submitted`, `invited`/`joined`, `placeholder`/`ready`;
  - designations: `gold-standard-contributor`/`senior-clinical-reviewer`/`educational-advisor`;
  - token grant sources: `top-up`/`exam-elite`/`referral`;
  - case regions, difficulties, KB regions and types, glossary categories and regions, toolkit categories: see DATABASE §6.
- **Field names** match the TypeScript interfaces: `SessionUser`, `UserSettings`, `CaseItem`, `KnowledgeArticle`, `GlossaryTerm`, `ToolkitResource`, `Testimonial`, `ReportRecord`, `DraftRecord`, `FeedbackResult`, `ExamAttempt`, `TokenGrant`, `Payment`, `Referral`, `UserRecord`, `PricingConfig`, `ResolvedPricing`, `Entitlements`, `LearningState`. Optional fields can be omitted or `null`.
- **Dates:** ISO strings. `planStartedAt` is a `YYYY-MM-DD` string. The frontend formats dates in `en-AU`.
- **Content identifiers must stay stable:** case ids (`elbow-001`), article slugs, glossary slugs and toolkit ids appear in URLs, bookmarks (`saved_items.ref`), related-content arrays and report history.
- **Images:** `case.views[].image`, `article.image` and `toolkit.thumbnail` are URL strings. Absent = the UI shows a labelled placeholder. Today some are data URLs or `/assets/...` paths.
- **Sample flag:** records may include `sample: true`. The UI shows "Sample" badges and a sample-data notice. Omit the flag for real data.
- **Hidden fields** must be absent (not empty strings) in student responses (ROLES §4). The frontend already tolerates missing optional fields.

---

## 5. Timers and clocks
- The Examiner countdown uses `startedAt + durationSeconds` against the client clock. Return **`serverNow`** with attempt and entitlement responses so the frontend can correct client clock skew (offset = serverNow − Date.now()).
- Plan expiry (`endsAt`, `daysLeft`) is computed on the server (P2).
- The client autosaves exam answers every ~500 ms of inactivity and drafts every ~700 ms. Respond quickly; consider per-resource rate limits rather than rejecting normal typing.

## 6. Idempotency and double-submit protection
| Action | Requirement |
|---|---|
| Start exam attempt (E1) | Idempotent per user + case while active (`charged: false` on repeat) |
| Submit exam attempt (E5) | Second call returns the existing report |
| Submit Coach report (R1) | Idempotent per `draftId` or `Idempotency-Key` |
| Purchases (P4/P5) | Provider idempotency keys; webhook handling must be idempotent |
| Invite buddy (B2) | 409 on a duplicate email per referrer |

## 7. Error handling expected by the UI
- Error body: `{ "error": { "code", "message", "fields?" } }`. The UI shows `message` in an inline alert or toast. Field errors can map to inputs.
- Use the business messages listed in BUSINESS_LOGIC (e.g. "You have no Examiner attempts remaining. Top up to start an attempt.").
- 404 for missing, draft or not-owned resources. The UI has "Case not available", "Feedback not found", "Article/term not found" states.
- 5xx: the UI should show a generic retry message. The frontend needs a small shared fetch wrapper for this (frontend task).
- Network failure during autosave: the frontend should keep local text and retry (frontend task). The server must accept the latest write.

## 8. Files and media
- **Uploads** (admin): case view photos, KB article image, toolkit thumbnail, toolkit PDFs → F1. Return public (or signed) URLs.
- **Toolkit PDFs** are the client's finished files and must be served unchanged. `pdfStatus = "ready"` enables download. Downloads can go directly to the URL or through T2 (to log activity and control access).
- **Static brand assets** stay in the frontend (`/public/assets`).

## 9. Demo behaviour to switch off or keep
| Behaviour | Location | Decision |
|---|---|---|
| Simulated payments ("Buy (demo)", "Confirm … (demo)", "DEMO-" receipts) | Purchase dialog, Checkout, Billing | Replace with real checkout; or keep a server demo mode (⚠️) |
| "Simulate join" | Study Buddy | Remove or demo-flag |
| "Reset demo data" + sample banners | Dashboard, My Reports, Progress, Profile | Remove or demo-only (⚠️) |
| Demo coach and marking notices ("no live AI", "deterministic demo scoring") | Workspace, Feedback | Keep while the rule engine is used; update copy if AI is added |
| Demo accounts | `lib/auth/store.ts` | Seed only in staging (⚠️) |
| KB import "demo" banner (file isn't read) | KB import | Remove once I1 parses real files |

## 10. Frontend changes required for integration (for planning; frontend scope)
The backend developer should know these will happen, so the API can support them:
1. Add an API client (base URL from env, `credentials: "include"`, error mapping, 401 handling).
2. Replace the bodies of the `lib/store/*` and `lib/auth/store.ts` functions with API calls. Hooks become data-fetching hooks with loading and error states. The `useHydrated()` "ready" pattern already exists for loading states.
3. **Reset password** page: accept `?token=` instead of `?email=`. **Forgot password:** show the neutral "If an account exists, we've emailed a link" message.
4. **Submit flows:** call R1/E5 and use the returned `report.id` for redirects. Remove client-side `assessReport`.
5. **Admin managers:** send per-item create/update/delete/status requests instead of saving the whole collection. Upload images via F1 instead of embedding data URLs.
6. **Checkout:** redirect to the payment provider and handle the return URL.
7. **Study Buddy:** use the server referral code; capture the referral code at sign-up (⚠️).
8. Remove `registerActivity` and the duplicate member registry; use the server's `users`.

## 11. Environments and configuration
| Variable (suggested) | Used by | Notes |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | Frontend | ⚠️ Not present yet; needed if the API is on another origin |
| `NEXT_PUBLIC_SITE_URL` | Frontend (sitemap/robots) | Already used |
| `DATABASE_URL`, `DIRECT_URL`, `AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, `APP_EMAIL`, `APP_PASSWORD`, `NEXT_PUBLIC_APP_URL` | Backend (inferred) | Present in `.env`, unused by the frontend; ⚠️ confirm the stack |
| Payment provider keys + webhook secret | Backend | ⚠️ |
| File storage bucket/CDN | Backend | ⚠️ |

**CORS:** only needed if the API is on a different origin. Allow the frontend origin with credentials, and the methods GET/POST/PUT/PATCH/DELETE.

## 12. Acceptance checks for a successful integration
1. Register → log in → `GET /auth/me` restores the session after a refresh; logout works; a guest hitting `/cases` is sent to login and back.
2. Student responses never include `pathology`, `rubric`, `acceptedTerminology`, `goldStandard` (before submission), `whyItMatters` (outside feedback) or `ai.*` (check the network tab).
3. Free user: can submit Coach Mode once per free case; premium cases are locked; Examiner Mode is blocked with 0 attempts.
4. Exam: starting twice (double click or refresh) charges one token; the timer survives a refresh; a time-up submit is marked `timedOut`; a second submit returns the same report.
5. The feedback score equals the sum of the domain scores and matches the current rule engine for the same input.
6. A plan purchase updates entitlements; a top-up increases `remaining`; payments appear in Billing.
7. Admin edits (case, article, term, toolkit, testimonial, pricing, member designation) appear immediately on public/student pages. Drafts stay hidden.
8. Suspending a user blocks their next request; they see the suspended screen.
