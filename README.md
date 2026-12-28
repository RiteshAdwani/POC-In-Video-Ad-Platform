# FrameCue — In-Video Ad Platform

**Live demo:** https://poc-in-video-ad-platform.onrender.com

A POC platform for attaching and tracking ads on hosted video content: admins upload videos and
attach pre-roll, mid-roll, and banner-overlay ads to them; an unauthenticated public player plays
each video with its ads injected at the right moment and reports what actually happened; an admin
dashboard turns that raw event stream into trustworthy impression/completion/CTR numbers.

## The problem this solves

Videos get published with no way to attach advertising to them, and when ads are placed by hand
there's no record of whether anyone actually watched one, skipped it, or sat through it. Sales
wants a number to put in front of a client; nobody can currently produce one that survives a
second look.

This POC's center of gravity is **event integrity** — the same playback event arriving twice must
never be counted twice, and the daily numbers on the dashboard have to be a real, defensible
aggregate derived from a raw event log, not a `COUNT(*)` that happens to work in a demo. See
[in-video-ad-platform.md](docs/phase-1/in-video-ad-platform.md) for the original problem brief this was built
against.

## What it actually does

| Actor             | Auth                                                                                 | Can do                                                                                                                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Admin**         | Short-lived JWT + rotating refresh cookie, issued at login with a password or Google | Upload videos; create/edit/delete reusable ad creatives; attach/edit/remove ad placements on their own videos; view an analytics dashboard — all scoped to their own inventory only              |
| **Public player** | None, by design                                                                      | Fetch a video's playback config (URL + its ads) and submit playback events. Cannot create, edit, or delete anything — there is no write path from the public side into video or ad configuration |

## Tech stack

| Layer         | Stack                                                                                                                                                                      |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend       | Express + TypeScript, PostgreSQL via Prisma (`@prisma/adapter-pg`), Zod validation, Pino structured logging, JWT auth, `openid-client` for Google sign-in                  |
| Frontend      | React 19 + TypeScript (strict) + Vite, React Router v7, antd v6, TanStack Query + Axios, `@ant-design/plots`                                                               |
| Video hosting | Cloudinary (real integration — upload + async transcode status polling), stubbed only for automated tests                                                                  |
| Infra         | Docker (multi-stage builds for both apps), `docker-compose` for local orchestration, nginx serving the built frontend as static files and forwarding `/api` to the backend |

## Architecture at a glance

```
Browser ──▶ nginx ──▶ static frontend (React SPA)
              │
              └── /api ──▶ Express API ──▶ Postgres
                  │
                  ├──▶ Cloudinary (video hosting/transcode)
                  │
            background jobs:
             · video status poller (5s)
             · daily-count aggregation scheduler (1h)
             · expired refresh-token cleanup (1h)
```

The browser only talks to the frontend's origin; nginx forwards `/api` calls to the backend, so
the refresh cookie stays on one site.

The full data model, request flows, and module-by-module breakdown live in
**[ARCHITECTURE.md](docs/ARCHITECTURE.md)**. The reasoning behind every non-obvious choice — the
event-dedup mechanism, session identity, aggregation strategy, ownership scoping, and more —
lives in **[DECISIONS.md](docs/DECISIONS.md)**, organized around exactly what the original spec says
this POC is graded on.

## Quick start

**Prerequisites:** Docker + Docker Compose, and a free [Cloudinary](https://cloudinary.com)
account (needed even to run this locally — video upload/transcode isn't stubbed for real usage).

```bash
cp .env.example .env
```

Every variable this project uses — and what each one is for — is documented directly in
[.env.example](.env.example); fill in the blanks in your new `.env`. `NODE_ENV`/`PORT`/
`CORS_ORIGIN`/`POSTGRES_USER`/`POSTGRES_PASSWORD`/`POSTGRES_DB` already have working local-dev
defaults, so only `JWT_SECRET`, `COOKIE_SECRET` and the three `CLOUDINARY_*` values need a real one
of your own — the secrets can be any long random string (`openssl rand -hex 32`), the Cloudinary
values come from your [Cloudinary dashboard](https://cloudinary.com/console).

**Google sign-in is optional.** It stays off, with no button on the login page, until both
`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set. To turn it on, in
[Google Cloud Console](https://console.cloud.google.com) → APIs & Services → Credentials, create an
**OAuth client ID** of type **Web application**, with this authorized redirect URI:

```
http://localhost:8000/api/v1/auth/oauth/google/callback
```

While the consent screen is in testing, add your Google account as a test user.

Google sign-in only admits a Google account already linked to a user (why:
[Sign in with Google](docs/DECISIONS.md#sign-in-with-google)). To link yours, get its account id —
the `sub` from `https://openidconnect.googleapis.com/v1/userinfo` in the
[OAuth Playground](https://developers.google.com/oauthplayground) — and add the row:

```bash
docker compose exec -T postgres psql -U app -d in_video_ad_platform -c "
  insert into identities (id, user_id, provider, provider_user_id, email_verified)
  select gen_random_uuid(), id, 'GOOGLE', '<your sub>', false
  from users where email = 'alice@example.com';"
```

One thing worth calling out since it's easy to get wrong: `DATABASE_URL`'s default is written for
the _host's_ view of Postgres (`localhost:5432`, exposed by `docker-compose.yml`) and matches
`POSTGRES_USER`/`POSTGRES_PASSWORD`/`POSTGRES_DB`'s own defaults — change it only if you changed
those. The backend _container_ itself connects using a different, internal hostname automatically;
`docker-compose.yml` overrides it for you, nothing to do there.

```bash
docker compose up
```

That's the whole setup — Postgres, the backend, and the frontend all come up from one command.
Once it's up:

- Frontend: http://localhost:5173
- Backend health check: http://localhost:8000/health

Seed two user accounts. Run this from the host, not inside the container — the backend's
production image is built with `--omit=dev`, and seeding needs the dev-only `tsx` runner.
`docker-compose.yml` exposes Postgres on `localhost:5432` for exactly this:

```bash
npm install
npm run seed --workspace=backend
```

| Email               | Password      |
| ------------------- | ------------- |
| `alice@example.com` | `password123` |
| `bob@example.com`   | `password123` |

Two accounts exist specifically so cross-user ownership scoping is demonstrable.

## Local development (outside Docker)

```bash
npm install
npm run dev:backend    # tsx watch, port 8000 — needs Postgres reachable via DATABASE_URL
npm run dev:frontend   # vite dev server, port 5173, proxies /api to :8000
```

`npm run typecheck` / `npm run lint` run across both workspaces from the repo root.

## Running the tests

```bash
docker compose up -d postgres   # the tests need the Postgres container running
npm test                        # backend tests (Vitest)
```

The tests use their own `<POSTGRES_DB>_test` database on the same server — created and migrated
automatically on each run, and emptied before every test, so your dev data is never touched.
Video hosting runs against a deterministic fake, so no Cloudinary calls are made.

## Debugging

`docker-compose.override.yml` runs the Docker backend with the Node inspector on
`127.0.0.1:9229` (local only — production never reads this file). In VS Code, run the
**Backend: attach to Docker** configuration from `.vscode/launch.json` and set breakpoints in the
`.ts` files. There are also configs to run the backend locally under the debugger and to debug the
open test file — see [backend/CLAUDE.md](backend/CLAUDE.md#debugging).

## CI

Every pull request runs [`.github/workflows/ci.yml`](.github/workflows/ci.yml): lint, typecheck
and the backend tests against a Postgres service, `npm audit` on production dependencies, then
both Docker images are built and scanned with Trivy. Any HIGH or CRITICAL finding with a fix
available fails the run. Dependabot opens weekly update PRs for npm packages, base images and
the workflow's actions.

## Documentation map

| Doc                                                                                          | What's in it                                                                                                                   |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| [README.md](README.md)                                                                       | You are here — quick start, high-level overview                                                                                |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)                                                 | Data model, backend modules, frontend structure, key flows (upload pipeline, ad playback engine, event ingestion, aggregation) |
| [docs/DECISIONS.md](docs/DECISIONS.md)                                                       | Why each non-obvious design choice was made — organized around what this POC is actually graded on, plus known gaps            |
| [docs/phase-1/in-video-ad-platform.md](docs/phase-1/in-video-ad-platform.md)                 | The original problem brief, unmodified                                                                                         |
| [docs/phase-2/React-to-Fullstack-201.md](docs/phase-2/React-to-Fullstack-201.md)             | The 201 learning path this project is being extended for                                                                       |
| [docs/phase-2/fullstack-201-expansion-plan.md](docs/phase-2/fullstack-201-expansion-plan.md) | How FrameCue grows to cover the 201 syllabus, phase by phase                                                                   |
