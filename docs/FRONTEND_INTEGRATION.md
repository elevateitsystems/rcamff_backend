# Frontend integration guide: updates of 27 and 28 December 2026

This guide covers every backend change since the version that is live now, and what to change in the Next.js app (`rcamff`).

**27 December** added real AI marking and the AI coach. **28 December** added all 31 body regions, region-specific section headings, checklists, wording advice and several fixes.

## 1. Quick start

A patch with all the required code changes is next to this file: [`frontend-changes-2026-12-28.patch`](./frontend-changes-2026-12-28.patch). It was made against frontend commit `4f677fc` (14 December, `main`). With it applied, the type check, lint and production build pass, and the main screens were tested in Chrome against the new backend.

```bash
git checkout -b backend-dec-28
git apply --check frontend-changes-2026-12-28.patch   # no output = it fits
git apply frontend-changes-2026-12-28.patch
npx tsc --noEmit && npm run lint && npm run build
```

If you prefer to make the changes by hand, section 5 lists them file by file.

**Deploy the backend first.** Today's frontend keeps working with the new backend. The patched frontend needs the new backend, because the region lists come from `GET /regions`.

To test locally, set `NEXT_PUBLIC_API_BASE_URL=http://localhost:4000` and run the frontend on port 3000. The full API reference is at `http://localhost:4000/api/docs`, and `openapi.json` in the backend repo has the same content.

## 2. Everything that changed

| # | Date | Change | Frontend work |
|---|---|---|---|
| 1 | 27 Dec | Reports are marked by AI, not by word matching | Waiting message (3.1) |
| 2 | 27 Dec | New error `503 MARKING_UNAVAILABLE` | Add the code (3.2) |
| 3 | 27 Dec | A missed main diagnosis limits the total to 49 | None |
| 4 | 27 Dec | The reply to a Coach submit includes the Gold Standard | None |
| 5 | 27 Dec | Expired Examiner attempts are marked in the background | Check only (3.3) |
| 6 | 27 Dec | The coach answers with AI, remembers the conversation and can refuse | Check only (3.4) |
| 7 | 27 Dec | The coach is blocked during any Examiner attempt, and limited per minute | Check only (3.4) |
| 8 | 28 Dec | 31 body regions instead of 6, from the new `GET /regions` | **Required** (4.1) |
| 9 | 28 Dec | Section headings differ by region (`reportSections` on a case) | **Required** (4.2) |
| 10 | 28 Dec | A checklist for each section in the feedback | Show it (4.3) |
| 11 | 28 Dec | Terminology replies include "Instead of X, write Y" lines | None (4.4) |
| 12 | 28 Dec | New endpoint to resend an admin's setup link | Add a button (4.5) |
| 13 | 28 Dec | The API accepts both `writexrayreports.com` and `www.` | None (4.6) |
| 14 | 28 Dec | Reset links appear in the API reply only when developing on localhost | None (4.6) |
| 15 | 28 Dec | Toolkit PDFs and thumbnails are ready to upload | One CSS class (4.7) |
| 16 | 28 Dec | Email links and the return from Stripe lead to the site the student is using | None |
| 17 | 28 Dec | A paid pass is active when the student returns from Stripe, even if the webhook is late | None |

**Not changed:** login and tokens, drafts, autosave, payments, referrals, progress, the six section **keys**, character limits and all existing URLs. No endpoint or field was removed.

## 3. 27 December: AI marking and coach

### 3.1 Submitting a report takes longer

Applies to `POST /me/reports/coach` and `POST /me/exam-attempts/{id}/submit`. The request and response shapes are the same as before.

- The reply usually takes 10–20 seconds and can take about 80 seconds.
- Do not add a timeout or an abort signal to these two calls.
- Show a clear waiting message and keep the submit button disabled. The patch adds: "Marking your report. This usually takes 10–20 seconds and can take over a minute. Please keep this page open."
- Keep sending the same `Idempotency-Key` when the student retries. `CoachWorkspace.tsx` already does. A repeat returns the same report with status 200 instead of 201.

`feedback.engine` is now `ai-rubric-v2`. Older reports keep their old engine name and score. Don't use this value in the UI logic.

### 3.2 When marking fails

```json
HTTP 503
{ "error": { "code": "MARKING_UNAVAILABLE",
  "message": "We couldn't mark your report just now. Your work is saved. Please try again in a minute." } }
```

No report is created. The draft or attempt is kept, and a retry does not use another Examiner attempt. Show `error.message`, stay on the page and let the student submit again. The existing `catch` blocks already do this; only the error code needs adding to `lib/api/errors.ts`.

If the server's proxy gives up first, you get a 502 or 504 without JSON. `toApiError` already handles that. The student can submit again safely.

### 3.3 Expired Examiner attempts

When the time runs out, the server marks the last autosaved text in the background. Until that finishes, the attempt still has `status: "active"` with `secondsLeft: 0`. This can last from a few seconds to several minutes if the AI is down.

- Don't treat `status: "active"` alone as "can be resumed". Check `secondsLeft > 0` as well. My Reports already does.
- Submitting an expired attempt is still allowed. It returns the finished report.

### 3.4 Coach

`POST /coach/respond` has the same request and response shape.

| Situation | Reply |
|---|---|
| AI answer | `source: "ai"` |
| Built-in guide answers (AI off, daily limit reached, or reply blocked by the safety check) | `source: "guide"` |
| Student asks for the diagnosis, a confirmation ("am I right?") or report text | `kind: "refusal"`, status 200, usually with `bullets` |
| Student has an Examiner attempt in progress, on any case | `403 COACH_NOT_AVAILABLE` |
| More than 10 questions or checks in a minute | `429 RATE_LIMITED` |

- `kind: "refusal"` is a normal message, not an error. Show it like any other coach message.
- The server remembers the last 6 messages for each case and section. Don't send the conversation yourself.
- `reply` also accepts an optional `sectionText` (max 700 characters). Sending the student's current text gives better answers:

```ts
practiceApi.coach({ caseId, domain, kind: "reply", question, sectionText: sections[domain]?.slice(0, 700) });
```

This is an optional improvement and is **not** in the patch.

## 4. 28 December: regions, headings, checklists and fixes

### 4.1 Body regions: `GET /regions`

Public, no token needed. Returns all 31 regions in display order.

```json
{
  "regions": [
    {
      "region": "Chest",
      "category": "Axial",
      "toolkitId": "chest-reporting-checklist",
      "sections": [
        { "key": "adequacy", "letter": "A", "title": "Adequacy", "prompt": "…", "placeholder": "…", "limit": 600 },
        { "key": "alignment", "letter": "A", "title": "Airways / Apices", "prompt": "…", "placeholder": "…", "limit": 600 }
      ]
    }
  ]
}
```

(Shortened: `sections` always has six items.)

| Category | Regions |
|---|---|
| Axial | Chest, Cervical Spine, Thoracic Spine, Lumbar Spine, Sacrum & Coccyx, Pelvis |
| Upper Limb | Shoulder, Clavicle, AC Joint, Scapula, Humerus, Elbow, Forearm, Wrist, Hand |
| Lower Limb | Hip, Femur, Knee, Tibia & Fibula, Ankle, Foot |
| Paediatric | Paediatric Hip, Paediatric Elbow, Paediatric Knee, Paediatric Foot, Paediatric Growth Plate |
| Special Examinations | Scoliosis, Leg Length, Bone Age, Long Bone Survey, Trauma Series |

Rules:

- Remove the fixed list of six regions. Use `region` exactly as returned for cases, filters and `focusRegions`.
- Always use `encodeURIComponent(region)` in links. `Tibia & Fibula` breaks a URL without it.
- Case filters and the dashboard should list only regions that have at least one case. Today there are cases for six.
- The admin case form and the "Preferred practice areas" setting should list all 31.
- `toolkitId` matches `id` in `GET /toolkit`, if you want to link a case to its checklist PDF.

### 4.2 Section headings by region

The client's sheets use different headings for some regions. The keys never change, so saved drafts and reports are unaffected.

| Region | `alignment` | `cartilage` |
|---|---|---|
| Most regions | Alignment | Cartilage / Joint Spaces |
| Chest | **Airways / Apices** | **Cardiomediastinum** |
| Cervical Spine | Alignment | **Canal / Disc Spaces** |
| Thoracic Spine, Lumbar Spine | Alignment | **Cartilage / Disc Spaces** |

Two standard headings also changed: `bones` is now "Bones" (was "Bone") and `softTissues` is "Soft Tissues" (was "Soft Tissue"). On a chest, the prompt and placeholder of `softTissues` are about the lungs.

`GET /cases` and `GET /cases/{id}` now include `reportSections`: the six sections for that case, in order, in the same format as above. Which heading to use where:

| Screen | Source |
|---|---|
| Coach workspace, coach panel, Gold Standard | `caseData.reportSections` |
| Feedback cards and "Your Report" | `report.feedback.domains[].title`, the heading saved when the report was marked |
| Progress and dashboard averages across regions | The general titles from `reportDomains` |

Keep `reportDomains` in `lib/feedback/engine.ts` for the order, the colour (`tone`) and as a fallback.

### 4.3 Checklist in the feedback

Each `feedback.domains[]` item can have a new field:

```json
{ "key": "cartilage", "title": "Cardiomediastinum", "score": 9, "max": 10,
  "checklist": ["Cardiac size / contour", "Mediastinal width / contours", "Aortic contour", "Hilar size / symmetry"] }
```

- It is general advice and never affects the score. Say so on screen, so that students don't read it as a list of mistakes.
- Reports marked earlier don't have it. Use `domain.checklist?.length`.

### 4.4 Coach guidance

Hints, explanations and measurements now follow the client's checklist for the region. A `terminology` reply now has `bullets` as well as `links`:

```json
{ "kind": "terminology", "title": "Terminology · Cardiomediastinum", "text": "…",
  "bullets": ["Instead of “Big heart”, write “Cardiomegaly”"],
  "links": [{ "label": "Mediastinum", "href": "/glossary?q=Mediastinum" }], "source": "guide" }
```

`CoachPanel.tsx` already shows `bullets`, so there is nothing to change.

### 4.5 Resend an admin's setup link

`POST /admin/members/{id}/setup-link`, no body. Returns `{ "ok": true }` and emails a new link that works for 72 hours. Older links stop working.

- Show the button only when the signed-in user is a super admin and the member has `role: "admin"`, `canSignIn: false` and `status: "active"`.
- Errors: `403` not a super admin, `404` not found, `409` the member already has a password or is suspended, `429` more than 10 a minute.

### 4.6 Login and password reset

- **`www`**: visitors on `https://www.writexrayreports.com` could not log in, because the API accepted only the address without `www`. Both now work. Please still redirect `www` and `rcamff.vercel.app` to `https://writexrayreports.com`, because a login is stored separately for each address.
- **Forgot password**: `POST /auth/forgot-password` returns `resetToken` and `resetUrl` only on a developer's own computer with `EXPOSE_RESET_LINKS=true` in the backend `.env`. Everywhere else the link is only emailed. Never depend on these fields.

### 4.7 Toolkit

All 32 checklists are ready as PDFs with thumbnails. After they are uploaded, `GET /toolkit` returns `pdfStatus: "ready"` and a `thumbnail` for each one. The toolkit page already supports both. Add `object-left` to the thumbnail so that the title isn't cut off.

## 5. Changes by file

All of these are in the patch.

| File | Change |
|---|---|
| `lib/api/types.ts` | Add `ReportSectionInfo` and `RegionInfo`; add `reportSections?` to `StudentCase` |
| `lib/api/services.ts` | Add `contentApi.regions()` and `adminApi.resendSetupLink(id)` |
| `lib/api/errors.ts` | Add `MARKING_UNAVAILABLE` |
| `lib/api/notify.ts` | Add a success message for the setup link |
| `lib/demo-data.ts` | `BodyRegion` becomes `string`; remove `bodyRegions` |
| `lib/feedback/engine.ts` | Add `checklist?: string[]` to `DomainResult` |
| `lib/store/regions.ts` | **New.** `useRegions()` and `useSections(caseData)` |
| `lib/store/users.ts` | Add `resendSetupLink` |
| `workspace/[id]/CoachWorkspace.tsx` | Use `useSections(caseData)`; waiting message |
| `workspace/[id]/CoachPanel.tsx` | Use `useSections(caseData)` |
| `workspace/[id]/coach-workspace.css` | Let long headings wrap ("Cardiomediastinum") |
| `workspace/[id]/ExamWorkspace.tsx` | Waiting message |
| `workspace/[id]/feedback/page.tsx` | Headings (4.2) and checklist (4.3) |
| `workspace/[id]/gold-standard/page.tsx` | Use `useSections(caseData)` |
| `cases/page.tsx` | Region filter from the API; old lower-case links still work |
| `my-reports/page.tsx` | Region filter from the student's own reports; no more "Elbow" as a default |
| `progress/page.tsx` | `encodeURIComponent` in region links |
| `student/dashboard/StudentDashboard.tsx` | Up to six regions that have cases; `encodeURIComponent` |
| `profile/PreferencesTab.tsx` | All 31 regions |
| `admin/cases/page.tsx` | All 31 regions in the form |
| `admin/users/page.tsx` | "Resend link" button |
| `components/ReportingToolkitPage.tsx` | `object-left` on thumbnails |

The two pieces the other files depend on:

```ts
// lib/api/types.ts
export interface ReportSectionInfo { key: ReportDomain; letter: string; title: string; prompt: string; placeholder: string; limit: number }
export interface RegionInfo { region: string; category: string; toolkitId: string; sections: ReportSectionInfo[] }

// lib/store/regions.ts
const NONE: RegionInfo[] = [];

export function useRegions(): RegionInfo[] {
  return useQuery<RegionInfo[]>("content/regions", contentApi.regions).data ?? NONE;
}

export function mergeSections(fromApi?: ReportSectionInfo[]) {
  return reportDomains.map((domain) => ({ ...domain, ...fromApi?.find((section) => section.key === domain.key) }));
}

export function useSections(item?: { reportSections?: ReportSectionInfo[] }) {
  const sections = item?.reportSections;
  return useMemo(() => mergeSections(sections), [sections]);
}
```

Call `useSections` before any early `return` in a page, as with every React hook.

## 6. Worth fixing at the same time (not in the patch)

- `documintCommunityHref` in `app/lib/navigation.ts` points to `/community`, which returns 404. Hide the link or create the page.
- The feedback page says "sample content pending clinical review". Keep it until the client has approved the reference reports.
- The notification switches in Settings are saved, but no such emails are sent yet.
- The `rcamff` repository is public on GitHub. Check that this is intended.

## 7. Test checklist

**Coach Mode**
- [ ] A chest case shows "Airways / Apices" and "Cardiomediastinum"; a knee case shows the standard headings
- [ ] Headings don't overlap on a phone or a small laptop
- [ ] A draft saved before the update opens with all its text
- [ ] The waiting message shows, and a double click creates one report
- [ ] With marking off (`AI_MARKING_ENABLED=false` on the backend), the error shows, the text stays and submitting later works
- [ ] "What is the diagnosis?" and "Am I right?" get a polite refusal
- [ ] Terminology shows "Instead of …, write …"

**Examiner Mode**
- [ ] The waiting message shows; the marked report opens
- [ ] The coach on another case is blocked with a clear message during an attempt
- [ ] An attempt left to expire appears in My Reports once it has been marked

**Feedback**
- [ ] A new report shows the checklist; an old report opens without errors
- [ ] The Gold Standard tab and comparison page use the right headings

**Regions**
- [ ] `/cases?region=Tibia%20%26%20Fibula` and `/cases?region=knee` don't break the page, and the second shows the knee cases
- [ ] Preferences save with a new region, such as Paediatric Growth Plate
- [ ] An admin can create a case for a new region, such as Hip

**Admin and toolkit**
- [ ] "Resend link" shows only for a super admin, on admins who have no password
- [ ] All 32 checklists have a thumbnail and download

**Site**
- [ ] Login works on the main address, and `www` redirects to it

## 8. Still waiting for the client

These may lead to more frontend work later:

- Whether the platform should also write model reports, or only mark and coach.
- Whether the workbooks are downloads or interactive pages.
- Real cases and images. The current eight are samples.
- A few checklist values that contradict each other. They are left out of the API until confirmed.
