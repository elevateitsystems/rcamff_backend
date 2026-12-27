# WriteXrayReports API

Backend for **WriteXrayReports**, a radiographic report-writing practice platform.
Built with NestJS 11, Prisma 6, PostgreSQL and Redis.

Product and API requirements live in [`docs/`](./docs/README.md).

## Requirements

- Node.js 22+ (tested on 26)
- PostgreSQL 16+
- Redis 7+

`docker compose up -d` starts Redis and MinIO locally (ports bound to 127.0.0.1). PostgreSQL is not included: use the one
installed on your machine and set its user and password in `DATABASE_URL`.

## Setup

```bash
yarn install
cp .env.example .env          # then fill in the values
npx prisma migrate deploy     # create / update the database schema
yarn seed:admin               # create the super admin from SYSTEM_EMAIL / SYSTEM_PASSWORD
yarn db:seed                  # pricing, faculty and the (dummy) content library — never overwrites
```

`yarn db:seed --force` also resets seeded content items to `prisma/seed-data/*.json`.
In the Docker image (no ts-node) run `node dist/cli/seed.js` instead.

## Run

```bash
yarn start:dev        # watch mode
yarn build && yarn start:prod
```

- API base: `http://localhost:4000/api`
- Health: `GET /api/health`
- API docs (non-production): `http://localhost:4000/api/docs` — every endpoint, request/response schema and
  error status. `openapi.json` in the repo root is regenerated on each non-production start.

## API overview

| Area | Paths | Access |
|---|---|---|
| Auth | `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/me`, `/auth/forgot-password`, `/auth/reset-password`, `/auth/change-password` | public / session |
| Me | `/me`, `/me/settings`, `/me/learning`, `/me/saved/{kind}/{ref}`, `/me/learning-events` | session |
| Pricing & billing | `/pricing`, `/me/entitlements`, `/me/billing`, `/checkout/plan`, `/checkout/product`, `/webhooks/payments` (Stripe) | public / session |
| Cases | `/cases`, `/cases/{id}`, `/cases/{id}/gold-standard`, `/members/public` | session |
| Practice | `/me/drafts`, `/me/reports`, `/me/reports/coach`, `/me/progress`, `/me/exam-attempts` | session |
| Learning resources | `/knowledge-base`, `/glossary`, `/toolkit`, `/testimonials`, `/support/messages` | public |
| Study Buddy | `/me/referrals` | session |
| AI Coach | `/coach/respond` | session (case must allow Coach Mode) |
| Admin | `/admin/dashboard`, `/admin/{cases,articles,glossary,toolkit,testimonials}`, `/admin/knowledge-base/imports`, `/admin/uploads`, `/admin/pricing`, `/admin/members`, `/admin/faculty`, `/admin/payments` | admin |

Students never receive hidden case fields (`pathology`, Gold Standard, rubric, accepted terminology);
reports are marked on the server, and Examiner timers use the server clock (expired attempts are auto-submitted).

## Payments (Stripe, AUD)

Paid passes and top-ups use hosted Stripe Checkout; purchases are applied only by the signed webhook
(`POST /api/webhooks/payments`, see `.env.example` for the events). Without Stripe keys (development) checkout returns
`503 PAYMENTS_UNAVAILABLE`; production refuses to start without them. Admins refund from `/admin/payments/{id}/refund`.
For local webhook testing: `stripe listen --forward-to localhost:4000/api/webhooks/payments`.

## Uploads (MinIO / S3)

Admin uploads (JPG/PNG/WebP and PDF ≤ 20 MB, MP4/WebM ≤ 200 MB) are checked by file content and stored in the
`AWS_S3_BUCKET` bucket as `<purpose>/<yyyy>/<mm>/<random>.<ext>`. The returned URL is public
(`AWS_S3_PUBLIC_URL`, or `<AWS_S3_ENDPOINT>/<bucket>`). If the bucket is missing, it is created at startup with a
public-read policy. Without storage settings, uploads return `503 STORAGE_UNAVAILABLE`; production refuses to start.

## AI Radiographic Coach

`POST /api/coach/respond` powers Coach Mode. The stage guide and terminology come from the built-in guide. Section
checks and free questions use OpenAI (`OPENAI_API_KEY`, `OPENAI_MODEL`). The model never receives hidden case fields.
Diagnosis-seeking questions are refused before any AI call, and replies that mention the case pathology are replaced
by the guide. Each user gets `COACH_DAILY_LIMIT` AI replies a day. Over the limit, or if OpenAI fails, the coach answers
from the guide (`source: "guide"`).

## Quality checks

```bash
yarn typecheck        # strict TypeScript
yarn lint             # ESLint + Prettier
yarn test             # unit tests
yarn test:e2e         # end-to-end tests (uses <db>_test database and Redis DB 15)
```

## Conventions

- **Base path** `/api`; JSON with **camelCase** keys.
- **Errors**: `{ "error": { "code": "STRING_CODE", "message": "…", "fields": { … } } }` with the matching HTTP status
  (see `src/common/errors/error-codes.ts`).
- **Auth**: `POST /auth/login` returns an `accessToken` (JWT, 15 min) and a `refreshToken` (30 days, single use).
  Send `Authorization: Bearer <accessToken>` on every request. On `401 TOKEN_EXPIRED`, call `POST /auth/refresh`
  with the refresh token, store the **new** pair, and retry. On `401 INVALID_REFRESH_TOKEN`, sign in again.
  Logout, password changes and suspensions end the session at once, so its access tokens stop working immediately.
  Every route requires a token unless marked `@Public()`; roles via `@Roles('admin')`.
  Identity always comes from the token's session, never from request data.
- **Roles**: `student` and `admin`. `super_admin` is internal and shown to the frontend as `admin`. Only the super
  admin can add or suspend admins, and it is created only via `yarn seed:admin`. Faculty credited on cases
  (contributor/reviewer) are records in `/admin/faculty`, not user accounts.

## Security summary

Argon2id password hashing · short-lived JWT access tokens backed by revocable sessions · rotating single-use refresh tokens
(stored hashed; replaying an old one signs that device out) · no auth cookies, so no CSRF surface ·
strict CORS allow-list · signed Stripe webhooks · uploads checked by file content · Helmet headers (HSTS in production) · Redis-backed rate limiting · strict input validation
(unknown fields rejected) · 1 MB body limit · environment validated at startup (production requires HTTPS URLs, mail, Stripe, storage and JWT_ACCESS_SECRET) ·
no internal error details in responses · non-root production Docker image with no baked-in secrets.

## Developer

Sazedul Islam — https://sazedulislam.me
