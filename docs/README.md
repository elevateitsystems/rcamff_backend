# WriteXrayReports — Backend Handover Documentation

This folder describes everything the backend needs to provide for the **existing, completed frontend** of WriteXrayReports. It was produced by analysing the frontend source code. It does **not** contain backend code.

> **Status of the frontend:** Phase 1 is a complete, frontend-only application. It has **no backend, database, real authentication, payment provider or AI model**. Every piece of data is stored in the browser's `localStorage`, and payments, emails, marking and coaching are simulated. The job of the backend is to replace that browser storage with real, secure, multi-user services **without changing the user experience**.

---

## 1. What the product does

WriteXrayReports is an online education platform where radiography, chiropractic, podiatry and other health students practise **writing radiographic (X-ray) reports**.

1. A student opens a **case** (patient history, presenting question, one or more X-ray views).
2. The student writes a structured report in one of two modes:
   - **Coach Mode** (formative). The report is written in six sections: **A**dequacy, **A**lignment, **B**one, **C**artilage/Joints, **S**oft tissue (AABCS), plus **C**linical **I**mpression. A contextual coach gives guiding questions, hints, explanations and reading. There is no timer, and drafts are saved.
   - **Examiner Mode** (summative). There is one free-text REPORT field and one CLINICAL IMPRESSION field, with a countdown timer and no help. Each attempt consumes one **Examiner attempt token**.
3. The submitted report is **marked against the case rubric**. This is currently a deterministic rule engine. The student sees a score, grade, per-section feedback and the **Gold Standard** (model) report.
4. Progress analytics, learning resources (**Knowledge Base**, **Glossary**, **Reporting Toolkit** PDFs), access passes and Examiner top-ups, and a **Study Buddy** referral scheme support the core loop.
5. **Administrators** manage all content (cases, articles, glossary, toolkit, testimonials), pricing, and members, including academic designations.

## 2. Frontend technology (for context only)

| Item | Value |
|---|---|
| Framework | Next.js 16 (App Router), React 19, TypeScript |
| Styling | Tailwind CSS 4 |
| Data layer | `lib/store/*.ts`: thin functions over `localStorage` (see `lib/store/local.ts`) |
| Auth | `lib/auth/store.ts`: demo accounts in `localStorage` with salted SHA-256 hashes (**not secure**) |
| Marking | `lib/feedback/engine.ts`: deterministic rule-based marking (`FEEDBACK_ENGINE = "demo-rules-v2"`) |
| Coach | `lib/coach.ts`: predefined responses behind an async `coachEngine` boundary (ready for AI) |
| Seed content | `lib/demo-data.ts` (8 cases), `lib/content/*` (12 KB articles, 51 glossary terms, 32 toolkit PDFs, 3 testimonials), `lib/plans.ts` (plans and products) |

The frontend was deliberately built so that **every read and write goes through the functions in `lib/store/*` and `lib/auth/store.ts`**. Those functions are the integration seam: each one maps to an API call (see `INTEGRATION_REQUIREMENTS.md`).

## 3. Documents in this folder

| # | Document | Read it to learn… |
|---|---|---|
| 1 | [`PROJECT_FEATURES.md`](./PROJECT_FEATURES.md) | Every route, page and feature in the frontend, and what each one does |
| 2 | [`BACKEND_REQUIREMENTS.md`](./BACKEND_REQUIREMENTS.md) | What backend functionality each feature needs (data in/out, DB operations, validation, errors) |
| 3 | [`API_REQUIREMENTS.md`](./API_REQUIREMENTS.md) | Suggested endpoints, methods, request/response JSON and auth for each |
| 4 | [`DATABASE_REQUIREMENTS.md`](./DATABASE_REQUIREMENTS.md) | Suggested entities, fields, types, relationships and enums |
| 5 | [`BUSINESS_LOGIC.md`](./BUSINESS_LOGIC.md) | Rules and workflows: entitlements, tokens, exam timer, marking, analytics, referrals |
| 6 | [`ROLES_AND_PERMISSIONS.md`](./ROLES_AND_PERMISSIONS.md) | Roles, the permission matrix, and fields that must never reach students |
| 7 | [`BACKEND_DEVELOPER_CHECKLIST.md`](./BACKEND_DEVELOPER_CHECKLIST.md) | A prioritised implementation checklist by module |
| 8 | [`INTEGRATION_REQUIREMENTS.md`](./INTEGRATION_REQUIREMENTS.md) | What the frontend expects: function-to-endpoint mapping, auth/session, data contracts, errors |
| 9 | [`AI_INTEGRATION.md`](./AI_INTEGRATION.md) | How AI marking and the AI coach work |
| 10 | [`FRONTEND_INTEGRATION.md`](./FRONTEND_INTEGRATION.md) | What changed on 27 and 28 December 2026 and how to integrate it, with a ready patch |
| 11 | [`FRONTEND_FIXES.md`](./FRONTEND_FIXES.md) | Small frontend text changes left after the live check of 28 December 2026 |

**Suggested reading order:** README → PROJECT_FEATURES → ROLES_AND_PERMISSIONS → BUSINESS_LOGIC → DATABASE_REQUIREMENTS → API_REQUIREMENTS → INTEGRATION_REQUIREMENTS → CHECKLIST.

## 4. Conventions used in these documents

- **"Suggested"** means a recommendation. The backend developer may choose different names or structure, provided the frontend contract (field names and values) is honoured or the mapping is agreed.
- **⚠️ Needs Confirmation** marks anything the frontend does not define clearly, or that is a business decision for the project owner. A consolidated list is in section 7 below.
- Field names are given in the **camelCase used by the frontend TypeScript types**. The database may use snake_case. The API should return camelCase so the existing types can be reused.
- Dates are **ISO 8601 UTC strings** (e.g. `2026-11-30T09:15:00.000Z`) unless stated. `planStartedAt` is currently a date-only string (`YYYY-MM-DD`).
- Money is **AUD**, stored as numbers (e.g. `99`, `29.95`). The UI formats them as `AUD $99`.
- IDs are opaque strings. Today they look like `rpt-mw33rrxcsgcut` or `elbow-001`; any unique string (UUID, cuid) is fine. Content records also have **human slugs/codes** that appear in URLs (see INTEGRATION).

## 5. Key domain vocabulary

| Term | Meaning |
|---|---|
| **AABCS + CI** | The six report sections: Adequacy, Alignment, Bone, Cartilage/Joints, Soft tissue, Clinical Impression. Internal keys: `adequacy`, `alignment`, `bones`, `cartilage`, `softTissues`, `impression` |
| **Case** | A reporting exercise: patient context, X-ray views, Gold Standard report, marking rubric, coach hints |
| **Gold Standard** | The model report for a case, shown to students only **after** they submit |
| **Rubric** | Per-section maximum points and expected key points used for marking (the six sections total 100 points) |
| **Coach Mode / Examiner Mode** | Practice mode with help and drafts / timed exam mode with one token per attempt |
| **Examiner attempt (token)** | A credit consumed when an Examiner Mode attempt is explicitly started |
| **Plan / pass** | Access level: `free`, `semester` (120 days), `annual` (365 days). One-time payments that don't auto-renew |
| **Product** | A one-off purchase of Examiner attempts: `topup-1`, `topup-3`, `topup-5`, `exam-elite` |
| **Study Buddy** | Referral scheme: the referrer gets +3 tokens and the new student +2 when the buddy joins on an eligible pass |
| **KB ID** | Permanent Knowledge Base article identifier, e.g. `KB-AGE-012` |
| **Designation** | An academic title held by a faculty member: Gold Standard Contributor, Senior Clinical Reviewer or Educational Advisor (optionally "Founding") |

## 6. Environment variables observed

The repository's `.env` file (git-ignored; values intentionally not reproduced here) already declares the following names. **None of them are read by the current frontend code** except `NEXT_PUBLIC_SITE_URL` (used by `app/sitemap.ts` and `app/robots.ts`, which falls back to `https://writexrayreports.com`). They suggest an intended backend stack. **⚠️ Needs Confirmation** with the project owner before relying on them.

| Name | Likely purpose (inferred) |
|---|---|
| `DATABASE_URL`, `DIRECT_URL` | PostgreSQL connection (pooled / direct-for-migrations), likely Supabase-hosted |
| `AUTH_SECRET` | Session/JWT signing secret (naming matches Auth.js / NextAuth) |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | Google OAuth sign-in (**the current UI has no "Sign in with Google" button**) |
| `APP_EMAIL`, `APP_PASSWORD` | Outbound email account (e.g. Gmail SMTP app password) for password reset and invites |
| `NEXT_PUBLIC_APP_URL` | Public base URL of the app |

> The `.env` file also contains a comment with the demo admin credentials. Remove it before the file is shared or deployed.

## 7. Consolidated "Needs Confirmation" items

These are decisions the frontend cannot answer. Each is explained in context in the linked document.

1. **Backend stack and hosting.** Postgres/Supabase and Auth.js are suggested by `.env` but not confirmed.
2. **Payment provider** (e.g. Stripe), tax/GST handling and refunds. All purchases are simulated today. *(BUSINESS_LOGIC §6)*
3. **Examiner allowance after a plan expires or changes.** Today the plan allowance still counts after expiry, and attempts used under an earlier plan reduce a new plan's allowance. *(BUSINESS_LOGIC §2)*
4. **New-student referral reward (+2 tokens).** It is displayed but never granted in the frontend. How should the buddy be linked (referral code at sign-up)? *(BUSINESS_LOGIC §8)*
5. **Marking engine.** Port the rule engine to the server for Phase 1, or replace it with an AI model? *(BUSINESS_LOGIC §5)*
6. **AI Coach.** Is a server endpoint needed now, or later? *(BUSINESS_LOGIC §9)*
7. **How admin accounts are created.** Sign-up always creates `student` role accounts. *(ROLES §2)*
8. **Faculty members.** Can members with an academic designation (role `educator`) sign in, or are they credit-only records? *(ROLES §2)*
9. **Testimonial submissions.** Admins "review submissions", but there is **no student submission form** in the frontend. *(PROJECT_FEATURES §6)*
10. **Support contact form.** Today it opens the visitor's mail app (`mailto:`). Should it post to an API and store tickets? *(PROJECT_FEATURES §1)*
11. **Notification emails.** Practice reminders, new cases and weekly summary are user settings only; nothing sends them yet. *(BUSINESS_LOGIC §12)*
12. **Knowledge Base spreadsheet import.** Real file parsing, accepted formats, and whether Google Sheets sync is wanted. *(BUSINESS_LOGIC §11)*
13. **`/signup?plan=semester` links** from the pricing page. The plan parameter is currently ignored, and sign-up always starts on Free. *(PROJECT_FEATURES §2)*
14. **"Reset demo data"** and the sample/demo accounts. Keep them for demos, or remove them in production? *(INTEGRATION §9)*
15. **Data retention and privacy.** Account deletion and export are not present in the UI.
16. **Toolkit PDFs and case images.** Storage location (object storage/CDN) and who uploads the client's real files.
