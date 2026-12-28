# Frontend changes needed, 28 December 2026

Three small text changes. None of them is urgent, and the site works without them. Everything from the earlier version of this guide is already live.

Checked against `main` at commit `701cbbe`.

| # | Change | File |
|---|---|---|
| 1 | Explain a limited score | `app/(dashboard)/workspace/[id]/feedback/page.tsx` |
| 2 | Remove "(demo)" from the top-up buttons | `app/(marketing)/pricing/page.tsx` |
| 3 | Use the new section names | `HomepageSections.tsx`, `how-it-works/page.tsx` |

Changes 1 and 2 pass the type check and lint.

## 1. Explain a limited score

**Problem:** when a student misses the main diagnosis, the backend limits the total to 49. The page still says "sum of six sections". In a live test the sections added up to 54 and the page showed 49%, which looks like a mistake.

**Step 1.** Below `const allOpen = …`, add:

```tsx
// The backend limits the total when the main diagnosis was missed.
const scoreLimited =
  feedback.score < feedback.domains.reduce((sum, domain) => sum + domain.score, 0);
```

**Step 2.** Under the score ring, replace `Overall score · sum of six sections` with:

```tsx
{scoreLimited ? "Limited because the main diagnosis was missed" : "Overall score · sum of six sections"}
```

**Step 3.** In the Marking Breakdown tab, replace `The overall score is the total of these six sections.` with:

```tsx
{scoreLimited
  ? "The total is limited because the main diagnosis was missed."
  : "The overall score is the total of these six sections."}
```

Don't write the number 49 in the text, because the limit is a backend setting and can change.

## 2. Remove "(demo)" from the top-up buttons

The buttons open the real Stripe payment page. On line 159, change `"Buy top-up (demo)"` to `"Buy top-up"`.

## 3. Use the new section names

The report form and the feedback page already use the client's names. Two marketing pages still show the old ones.

| Old | New |
|---|---|
| Bone | Bones |
| Cartilage, Cartilage / Joints | Cartilage / Joint Spaces |
| Soft Tissue | Soft Tissues |

- `app/(marketing)/components/HomepageSections.tsx`, line 12
- `app/(marketing)/how-it-works/page.tsx`, lines 8 to 10

The Progress page gets its names from the API. They change by themselves after the next backend deployment.

## No change needed

**Referral codes.** Tested on the live site: `/signup?ref=CODE` fills in the code, the buddy shows as "Joined", and after the buddy bought a Semester Pass the referrer got +3 Examiner attempts and the buddy got +2.

These rules may help if someone asks about a missing reward:

- The reward comes once, when the buddy buys a Semester or Annual pass. Signing up alone gives no reward, although the list already says "Joined · Free Access".
- The code is linked only at sign-up. It can't be added to an existing account.
- An unknown code gives `400` with `error.fields.referralCode`, and the form shows the message.

**Payments and email links.** After the next backend deployment, the return from Stripe and the links in emails open the site the student is using. The pass is already active when the student returns.

**Forgot password.** The reply is only `{ "ok": true }`. Don't read `resetToken` or `resetUrl` from it; the current code doesn't.

## Test checklist

- [ ] A report that denies the main diagnosis explains why the total is lower than the sections
- [ ] A normal report still says "sum of six sections"
- [ ] The top-up buttons say "Buy top-up"
- [ ] The home page and How It Works use the new section names
