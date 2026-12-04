# WriteXrayReports API

Backend for **WriteXrayReports**, a radiographic report-writing practice platform.
Built with NestJS 11, Prisma 6, PostgreSQL and Redis.

Product and API requirements live in [`docs/`](./docs/README.md).

## Requirements

- Node.js 22+ (tested on 26)
- PostgreSQL 16+
- Redis 7+

`docker compose up -d` starts PostgreSQL, Redis and MinIO locally (ports bound to 127.0.0.1).

## Setup

```bash
yarn install
cp .env.example .env          # then fill in the values
npx prisma migrate deploy     # create / update the database schema
yarn seed:admin               # create the super admin from SYSTEM_EMAIL / SYSTEM_PASSWORD
```

## Run

```bash
yarn start:dev        # watch mode
yarn build && yarn start:prod
```

- API base: `http://localhost:4000/api`
- Health: `GET /api/health`
- API docs (non-production): `http://localhost:4000/api/docs`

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
- **Auth**: server-side sessions in an `HttpOnly; Secure; SameSite=Strict` cookie (`__Host-wxr_sid` in production).
  Every route requires a session unless marked `@Public()`; roles via `@Roles('admin')`.
  Identity always comes from the session, never from request data.
- **Roles**: `student`, `educator` (faculty), `admin`, `super_admin` (internal; shown to the frontend as `admin`).
  The super admin is created only via `yarn seed:admin`.

## Security summary

Argon2id password hashing · server-side sessions with instant revocation · CSRF protection (SameSite=Strict + origin check) ·
strict CORS allow-list · Helmet headers (HSTS in production) · Redis-backed rate limiting · strict input validation
(unknown fields rejected) · 1 MB body limit · environment validated at startup (production requires HTTPS URLs and mail) ·
no internal error details in responses · non-root production Docker image with no baked-in secrets.

## Developer

Sazedul Islam — https://sazedulislam.me
