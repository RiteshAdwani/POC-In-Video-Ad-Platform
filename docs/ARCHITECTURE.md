# Architecture

Companion to [README.md](../README.md) (overview/setup) and [DECISIONS.md](DECISIONS.md) (why, not
what). This doc is the "what" — the actual shape of the system.

## Contents

- [Data model](#data-model)
- [Backend](#backend)
- [Frontend](#frontend)
- [Deployment shape](#deployment-shape)

---

## Data model

Postgres via Prisma (`@prisma/adapter-pg`), schema at `backend/prisma/schema.prisma`. Models and
fields keep Prisma's `PascalCase`/`camelCase` in code and map to `snake_case` in the database
(`@@map`/`@map` - e.g. `AdPlacement.startOffsetSeconds` is `ad_placements.start_offset_seconds`);
constraint and index names follow the same `{table}_{column}_{pkey|fkey|key|idx}` pattern.

### Entities

| Model            | Purpose                                                                                     | Key fields                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `User`           | Owns videos and advertisements; everything else is scoped to one of these, transitively     | `email` (unique), `passwordHash` (null for a user who only signs in through Google or Microsoft), `emailVerifiedAt` (null until verified)                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `Identity`       | One Google or Microsoft sign-in linked to a user; deleted with its user                     | `provider` (GOOGLE/MICROSOFT), `providerUserId` (the provider's `sub`), unique together so one external account belongs to at most one user; `email`, `emailVerified` (as the provider reported them), `lastLoginAt`                                                                                                                                                                                                                                                                                                                                                     |
| `RefreshToken`   | One refresh token in a login's rotation chain; deleted with its user                        | `tokenHash` (SHA-256 of the cookie value, unique — the raw token is never stored), `familyId` (shared by every token rotated from one login), `replacedById` (null while current; points at its successor once rotated), `revokedAt`, `expiresAt`, `userAgent` (a label for a future sessions list, never a security check)                                                                                                                                                                                                                                              |
| `Video`          | Metadata only — the file itself lives at Cloudinary                                         | `status` (PROCESSING/READY/FAILED), `externalId` (Cloudinary `public_id`), `playbackUrl` (null until READY), `durationSeconds` (captured from Cloudinary at the PROCESSING→READY transition, or on a later on-demand `GET /:id/status` call if it was still missing then — see `checkAndUpdateVideoStatus`; only ever backfilled if that endpoint happens to be hit again for the video, since the background poller stops tracking a video once it's READY), `userId` (column `admin_id`), `deletedAt` (soft-delete only — see [Deletion behavior](#deletion-behavior)) |
| `Advertisement`  | A reusable ad creative — an image or video asset, placeable on many videos                  | `assetType` (IMAGE/VIDEO), `assetUrl`, `clickThroughUrl` (nullable, http/https only), `userId` (column `admin_id`), `deletedAt` (soft-delete only — see [Deletion behavior](#deletion-behavior))                                                                                                                                                                                                                                                                                                                                                                         |
| `AdPlacement`    | One instance of an `Advertisement` on one `Video`, at one position                          | `adType` (PRE_ROLL/MID_ROLL/BANNER_OVERLAY — the placement's own role, independent of the creative's fixed asset type), `startOffsetSeconds`, `durationSeconds` (banner-only), `skipAfterSeconds` (null = not skippable), `deletedAt` (soft-delete only — see [Deletion behavior](#deletion-behavior))                                                                                                                                                                                                                                                                   |
| `PlaybackEvent`  | Raw, append-only log — source of truth for every dashboard number                           | `videoId`, `adPlacementId` (nullable), `sessionId`, `eventType`, `occurredAt` (client-reported), `receivedAt` (server-set)                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `DailyCount`     | Derived, read-optimized aggregate — one row per (video, placement-or-none, event type, day) | `eventDate` (`@db.Date`), `eventCount`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `AggregationRun` | Audit trail — one row per aggregation execution                                             | `eventDate`, `status`, `startedAt`/`completedAt`, `rowsUpserted`, `error`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

Six `PlaybackEventType` values: `VIDEO_STARTED`, `VIDEO_FINISHED`, `AD_SHOWN`, `AD_SKIPPED`,
`AD_COMPLETED`, `AD_CLICKED` (why a 6th event beyond the original spec's five: [DECISIONS.md](DECISIONS.md#event-vocabulary)).

### The dedup constraint (the actual center of gravity of this POC)

`PlaybackEvent` carries two **partial** unique indexes instead of one plain one:

```prisma
@@unique([sessionId, eventType, adPlacementId], where: raw("ad_placement_id IS NOT NULL"), map: "playback_events_ad_event_dedup_key")
@@unique([sessionId, videoId, eventType], where: raw("ad_placement_id IS NULL"), map: "playback_events_video_event_dedup_key")
```

- **Ad-scoped events** (`adPlacementId` set): the same session posting the same event type for the
  same placement twice collapses to one row — e.g. two `AD_SHOWN` beacons for the same ad in the
  same viewing session are one fact.
- **Video-scoped events** (`adPlacementId` is null — `VIDEO_STARTED`/`VIDEO_FINISHED`): the same
  session posting the same event type twice also collapses to one row. `videoId` is included in
  this index even though the frontend's per-video `sessionId` generation already makes cross-video
  collisions practically impossible — without it, this rule on its own doesn't actually scope to a
  video at all, an asymmetry against the ad-scoped index that's cheap to close defensively.

Why two _partial_ indexes rather than one `@@unique([sessionId, eventType, adPlacementId])`:
Postgres treats `NULL` as distinct from every other `NULL` in a unique constraint. Without the
`WHERE ad_placement_id IS NULL` partial index, two separate `VIDEO_STARTED` events in the same
session (both with a null `adPlacementId`) would never collide, and dedup would silently fail for
every video-level event. Full reasoning in [DECISIONS.md](DECISIONS.md#event-identity--the-dedup-constraint).

`DailyCount` uses the identical partial-index pattern (`daily_counts_ad_scoped_key` /
`daily_counts_video_scoped_key`) for the same reason, one calendar day at a time.

A plain `[occurredAt]` index backs the aggregation job's scans — both the per-day recount and the
late-arrival check filter on an `occurredAt` range across every video. Two more,
`[videoId, eventType, occurredAt]` and `[adPlacementId, eventType, occurredAt]`, serve auditing a
disputed number: pulling the raw events behind one video's or placement's count for a given day,
to check them against `DailyCount`.

### Deletion behavior

`Video` and `AdPlacement`'s incoming relations from `PlaybackEvent`/`DailyCount` (and, for
`Video`, from `AdPlacement` too) are `onDelete: Restrict` — Postgres refuses to delete a row that
still has any event or aggregate history pointing at it (raises FK violation `P2003`). Since every
video or placement that's ever actually been watched has at least one such row, a hard delete of
either is, in practice, permanently blocked the moment it has real history. `Advertisement` is in
the same position one level up: `AdPlacement → Advertisement` is also `Restrict`, so an ad that's
ever been placed always has at least one placement row pointing at it.

**None of `deleteVideo`, `deleteAdPlacement`, or `deleteAdvertisement` hard-deletes — all three
are soft deletes.** `Video.deletedAt`/`AdPlacement.deletedAt`/`Advertisement.deletedAt` (nullable,
unset by default) get stamped with the current time instead of the row being removed. Deleting an
ad is still rejected with `409` while it has any live placement — the admin removes those first,
so retiring an ad never silently pulls it off a video. Removing a video retires its live
placements in the same transaction, so an ad is never left "placed" on a video nobody can open.

Every active view filters `deletedAt: null`: the default admin lists, the placement-create ad
lookup, the ad-placement counts on both grids, every write route's ownership check, event
ingestion, and every public-facing query (`listPublicVideos`, `getPlaybackConfig`) — so a retired
item stops appearing anywhere active, is never served to a new viewer, and can't be edited.
Retired items stay **readable** to their owner: the video/ad lists take `view=deleted` for a
"Deleted" view, and get-by-id plus the placement lists use a separate read-access ownership check
that doesn't filter `deletedAt` — a retired video's or ad's placement list then includes its
retired placements too, as a record of what ran where. The row itself, and every
`PlaybackEvent`/`DailyCount` row that references it, stays completely intact.
This is what actually resolves the tension the `Restrict` constraint above creates: something with
real history genuinely can never be hard-deleted, but retiring a video or an ad that's run its
course was never supposed to require that — soft delete gets you both "gone from every active
view" and "history untouched" at once, without ever touching the foreign key. Dashboard queries
scoped to a retired video/placement are deliberately left unfiltered by this — a retired item's
past numbers are still real facts about what happened while it was live.

---

## Backend

`backend/src/`, Express + TypeScript, feature-based module folders (`modules/<domain>/`, each with
its own routes/controller/service/schema/validators — not one giant `routes/`/`controllers/`
split across domains).

### Request pipeline (`app.ts`)

```
requestContext  →  helmet()  →  cors({ origin: CORS_ORIGIN, credentials })  →  express.json()
  →  cookieParser(COOKIE_SECRET)  →  pinoHttp (access log)
  →  GET /health
  →  /api/v1/auth                    →  requireAllowedOrigin  (login rate limited by IP)
  →  /api/v1/public                  (rate limited per route, by IP)
  →  /api/v1/{videos, advertisements, dashboard, aggregation}
       →  requireAuth  →  authenticatedApiRateLimiter (by user)
  →  errorHandler (global, last — 4-arg signature)
```

`errorHandler` normalizes `AppError` subclasses, Zod validation errors, and any unknown error
into one consistent `{ errors: [...], message, requestId }` shape — an unknown error is logged with full
context and never leaks its internals to the client.

### Module map

| Module           | Route prefix             | Auth                                                                                 | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------- | ------------------------ | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth`           | `/api/v1/auth`           | none, except `logout-all` (`requireAuth`); every route behind `requireAllowedOrigin` | `POST /login` — verifies email/bcrypt password, returns a JWT access token and sets the refresh cookie; a user with no password gets the same 401 as a wrong one. `POST /refresh` — rotates the refresh token (see [Sessions](#sessions-access-and-refresh-tokens)). `POST /logout` — revokes this login's family. `POST /logout-all` — revokes every login the user has. `GET /providers`, `GET /oauth/:provider/start`, `GET /oauth/:provider/callback` — Google sign-in (see [Sign in with Google](#sign-in-with-google)) |
| `videos`         | `/api/v1/videos`         | `requireAuth` + `requireOwnership` on per-id routes                                  | Admin CRUD for videos: multipart upload (streamed to Cloudinary, no local copy kept), paginated + searchable list, get-by-id (own videos, includes ad-placement count), on-demand status check, update, delete (soft delete — see [Deletion behavior](#deletion-behavior)). Mounts `adPlacements` nested under `/:videoId/placements`                                                                                                                                                                                        |
| `advertisements` | `/api/v1/advertisements` | `requireAuth` + `requireOwnership`                                                   | Admin CRUD for reusable ad creatives, with the same paginated + searchable list shape as `videos`; `GET /:id/placements` lists every video an ad is placed on                                                                                                                                                                                                                                                                                                                                                                |
| `adPlacements`   | nested under `videos`    | `requireAuth`; ownership derived from the **parent video**                           | Create/list/update/delete one placement of an ad on a video, with the placement business rules below                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `dashboard`      | `/api/v1/dashboard`      | `requireAuth`                                                                        | `GET /` — impressions/completions/skips/clicks/CTR/completion-rate/skip-rate/video-completion-rate + a daily trend series, scoped to the caller's own videos (optionally narrowed to one video, placement, or advertisement), reading only `DailyCount`                                                                                                                                                                                                                                                                      |
| `aggregation`    | `/api/v1/aggregation`    | `requireAuth`, no ownership check (system-wide)                                      | `POST /runs` — manually (re)aggregates one day, bypassing the scheduler's grace window — the "a client disputes a number" correction path                                                                                                                                                                                                                                                                                                                                                                                    |
| `public`         | `/api/v1/public`         | **none, deliberately**                                                               | `GET /videos` (public catalog, paginated + searchable, same shape as the admin lists), `GET /videos/:id/playback` (playback URL + ad list), `POST /events` (event ingestion). This module never imports the admin write controllers — see [DECISIONS.md](DECISIONS.md#read-only-enforcement)                                                                                                                                                                                                                                 |

### Ownership pattern

`requireAuth` (verifies the JWT, attaches `req.user`) then `requireOwnership(fetchResource,
paramName)` (fetches the resource, throws `NotFoundError` — 404, not 403 — if it doesn't exist
**or** isn't owned by the caller, so a guessing admin can't distinguish the two). A nested
resource like `AdPlacement` has no `userId` of its own — ownership is derived transitively
through its parent video, and that video must be the `:videoId` in the URL (the fetcher receives
every route param), so `/videos/A/placements/<a placement on B>` 404s rather than editing B's.

The shared Pino logger redacts the `authorization` and `cookie` request headers and the
`set-cookie` response header, and the access log (`lib/accessLog.ts`) hides the value of an OAuth
`code` in the logged URL, so no log line holds an access token, a refresh token, the OAuth state
cookie or a code that could be exchanged for tokens.

### Sessions: access and refresh tokens

Two tokens with different jobs:

|            | Access token                                        | Refresh token                                                                   |
| ---------- | --------------------------------------------------- | ------------------------------------------------------------------------------- |
| Form       | JWT, signed with `JWT_SECRET`                       | 32 random bytes (`lib/refreshToken.ts`), opaque                                 |
| Lifetime   | `ACCESS_TOKEN_TTL_MINUTES` (default 10)             | 14 days                                                                         |
| Travels as | `Authorization: Bearer …`, on every private request | the `refresh_token` cookie: `HttpOnly; Secure; SameSite=Lax; Path=/api/v1/auth` |
| Checked by | signature only (`requireAuth`), no database read    | a `RefreshToken` row, looked up by hash                                         |
| Revocable  | no — it expires                                     | yes — `revokedAt`                                                               |

`POST /auth/refresh` (`auth.controller.ts`, `auth.service.ts`) decides by the row it finds:

| Token state                                         | Result                                                                                                                                   |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| No cookie                                           | 401                                                                                                                                      |
| Unknown, revoked or expired                         | 401, cookie cleared                                                                                                                      |
| Current (`replacedById` null)                       | **Rotate:** in one transaction, create a successor in the same family, then set the old row's `replacedById` — new cookie + access token |
| Rotated ≤ 30 s ago, or lost a simultaneous rotation | **Second tab:** access token only, no new cookie (tabs share the cookie jar, so the browser already holds the successor)                 |
| Rotated > 30 s ago                                  | **Reuse:** revoke the whole family, log a warning, 401, cookie cleared                                                                   |

The rotation's update is conditional (`WHERE replaced_by_id IS NULL`), so when two requests rotate
the same token at once only one wins; the loser's successor is rolled back and it takes the
second-tab path. The 30-second window is measured from the successor's `createdAt`.

Rows are deleted 7 days after they expire, by the refresh-token cleanup job (see
[Background processes](#background-processes-started-in-serverts)).

`requireAllowedOrigin` rejects any `/auth` request whose `Origin` header isn't in `CORS_ORIGIN`
(403). A request with no `Origin` passes — browsers always send one on these POSTs. The OAuth
routes are page navigations, which usually carry no `Origin`; the `state` check protects those.

### Sign in with Google

`oauth.controller.ts` runs the OpenID Connect authorization code flow through `openid-client`.
Providers are switched on by their keys: `config/oauthProviders.ts` includes Google only when
`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are both set, and `GET /auth/providers` lists what's
on, which is what the login page draws its buttons from.

```
Login page ──link──▶ GET /oauth/google/start
                       · discovery (cached per provider, lib/oidcProviders.ts)
                       · new state + nonce + PKCE verifier → signed oauth_state cookie
                     ◀── 302 to Google
Google ──302──▶ GET /oauth/google/callback?code&state
                       · read and delete the oauth_state cookie
                       · swap the code for tokens; check state, nonce, PKCE and the ID token
                       · resolveOAuthSignIn (oauth.service.ts): match identities on (provider, sub)
                     ◀── 302 to FRONTEND_URL/auth/callback, with the refresh cookie on success
                         or ?error=<code> otherwise
```

The callback starts a session the same way a password login does (`issueRefreshToken`), so
everything after it is the refresh flow above. Matching rules and error codes are in
[DECISIONS.md](DECISIONS.md#sign-in-with-google).

### Request IDs (`middleware/requestContext.ts`)

Every request gets a fresh id generated by the server, so a caller can never choose it. It's
returned in the `X-Request-Id` response header and in every error body, and for a server error (5xx)
the frontend's error toast shows its first 8 characters as "ref: …". If the caller sent its own `X-Request-Id` and it's
a valid UUID, it's kept alongside as `clientRequestId`, for matching against the caller's own
logs, but never used as the id. The middleware runs the rest of the request inside an
`AsyncLocalStorage` store (`lib/requestContext.ts`), and a Pino `mixin` reads it, so every log
line written during the request carries `requestId` (and `clientRequestId`, if any), through
`req.log` or the plain `logger`, before or after an `await`. The access log's `req.id` is the
same id. Lines logged outside a request (startup, the poller, the aggregation scheduler) have
none.

### Rate limiting (`middleware/rateLimit.ts`)

`express-rate-limit`, one limiter per kind of traffic. Limits live in `rateLimit.constants.ts`.

| Limiter                       | Applied to                                | Counted by | Limit                                |
| ----------------------------- | ----------------------------------------- | ---------- | ------------------------------------ |
| `loginRateLimiter`            | `POST /auth/login`                        | IP         | 10 failed attempts / 15 min          |
| `playbackEventsRateLimiter`   | `POST /public/events`                     | IP         | 300 / min                            |
| `publicReadRateLimiter`       | `GET /public/videos`, `GET .../playback`  | IP         | 120 / min                            |
| `authenticatedApiRateLimiter` | every private route (mounted in `app.ts`) | user       | 300 / min                            |
| `uploadRateLimiter`           | `POST /videos`, `POST /advertisements`    | user       | 20 / hour, checked before the upload |
| `aggregationRateLimiter`      | `POST /aggregation/runs`                  | user       | 5 / min                              |

Over a limit, the request gets a `429` with `RATE_LIMITED` in the standard error body (the message
says how long to wait), plus `RateLimit`/`Retry-After` headers. Counters are kept in memory, so
they reset on restart and aren't shared between instances — running more than one backend
instance would need a shared store (e.g. Redis). `req.ip` reads `X-Forwarded-For` only as many
hops deep as `TRUST_PROXY` says, so a client can't fake its IP to get a fresh counter.

`/health` is never limited. The player sends events with `sendBeacon`, so a rejected event is
dropped silently and playback carries on.

### List pagination & search (`videos`, `advertisements`, `public/videos`, placements)

Every list endpoint shares one `paginationQuerySchema` (`page`, `pageSize`, optional `search`):
Prisma `skip`/`take` on the existing owner/scope-filtered `findMany`, plus a parallel `count({
where })` for the total, with the response carrying the array alongside a `{ page, pageSize, total,
totalPages }` meta block. `search` does a case-insensitive `contains` match on `title`, added to the
same `where` clause the ownership/scope filter already builds — a search term narrows the result
set, it never replaces the owner scoping. The two admin lists extend this with `view`
(`libraryListQuerySchema`): `deleted` swaps the `deletedAt: null` filter for `deletedAt: { not: null }`
and sorts by removal date, newest first.
The two placement lists (`/videos/:videoId/placements`, `/advertisements/:id/placements`) are
paginated the same way, minus `search`; their details pages load them as infinite lists (10 per
batch, via `useInfinitePaginatedQuery`), with a `useInfiniteScrollTrigger` marker at the bottom fetching
the next batch as it scrolls into view - a section of a page has no page number worth putting in
its URL. Each list sits in a card (title and count, the list under a sticky column header, a
"Showing N of M" footer): the details page fills the window and never scrolls itself, and the
card scrolls inside whatever height is left below the header and the compact stats card.

Every page-level paginated list (the two library pages) fetches through one shared hook,
`usePaginatedQuery`: it keeps the list's page, search term, and filters (each declared with a
default, e.g. `view`) in the URL (`?page=`, `?search=`, `?view=`), adds them to the query key, and
passes them to the list's fetcher as ready-to-send query params - filters are named after the
API's own params (`view`), so they go through as-is. Changing the search term or a filter drops the
page param in the same URL update, so the list refetches once, from page 1. When the current page
stops existing (e.g. after removing the only item on it), the hook steps back to the last real
page.

### Video upload → ready pipeline

1. Admin submits multipart form data; `multer` (memory storage, no disk write) buffers it.
2. `videoHosting.initiateUpload()` streams the buffer to Cloudinary as `resource_type: 'video'`
   with `eager_async: true` — Cloudinary returns a `public_id` immediately while transcoding
   continues in the background. Video row is created as `status: PROCESSING`,
   `externalId: public_id`. If the host errors or is unreachable, the admin gets a `502` and a
   `FAILED` row is kept as an audit trail (no `externalId`).
3. `startVideoPoller()` (background interval, 5s tick) re-checks every `PROCESSING` video against
   Cloudinary's Admin API, with **per-video exponential backoff** (in-memory `Map`, 5s → doubling
   → capped at 5min) so a slow video gets checked less and less often rather than hammering
   Cloudinary's rate limit. A transient failure (network blip, timeout) doesn't fail the video —
   only a genuine Cloudinary-reported error, or exceeding `MAX_PROCESSING_AGE_MS` (30min), does.
4. Once the eager transform's `secure_url` appears, the video flips to `READY` with `playbackUrl`
   and `durationSeconds` set. On failure, it flips to `FAILED` and the Cloudinary asset is
   best-effort deleted (a storage-cost cleanup, not a correctness requirement).
5. The same status-check logic (`checkAndUpdateVideoStatus`) backs both the poller and the
   on-demand `GET /:id/status` endpoint, so they can never drift out of sync.

### Ad placement rules (`adPlacements.validators.ts`)

- A banner overlay requires an IMAGE asset (and a set `durationSeconds`); pre/mid-roll requires a
  VIDEO asset.
- `PRE_ROLL` is always at offset 0; `MID_ROLL` must be > 0.
- If the video's `durationSeconds` is known, a mid-roll's or banner's `startOffsetSeconds` can't
  exceed it — skipped entirely (not failed closed) if the duration isn't known yet. The placement
  form (`CreateEditAdPlacementModal`) mirrors this same rule client-side (also fail-open when
  `durationSeconds` is `null`), so it surfaces as a form validation error instead of a generic
  backend-error toast.
- A banner's optional `skipAfterSeconds` (the same field pre/mid-roll ads use) must land before its
  own `durationSeconds` — otherwise the skip point would never actually arrive before the banner
  ends on its own.

### Event ingestion (`POST /api/v1/public/events`)

1. Zod-validate the payload shape, including two anti-abuse bounds: `occurredAt` is rejected if
   it's more than a few minutes in the future or more than several days in the past (so one
   request can't plant a fact into an arbitrary calendar day), and `sessionId` is capped at a
   fixed max length.
2. Video must exist (`400`, not `404` — no ownership concept on the public side, so an unknown
   video is invalid input) and must be `READY` — an event against a still-`PROCESSING` or `FAILED`
   video is rejected, since it can't have genuinely been watched.
3. If `adId` is present: must belong to the given video (else `400`); `AD_SKIPPED` is rejected for
   any placement with no `skipAfterSeconds` configured, regardless of ad type (not a banner-specific
   rule — a video ad with no skip point configured is rejected the same way); for
   `AD_COMPLETED`/`AD_SKIPPED`/`AD_CLICKED`, checks whether a prior `AD_SHOWN` exists for the same
   session+placement — if not, flags
   `outOfOrder: true` for the structured log **only**, never rejects (network can genuinely
   deliver events out of order).
4. Inserts the row. **The dedup enforcement is the database's partial unique constraint, not
   application logic** — a collision throws Prisma error `P2002`, caught and turned into a `200`
   (not an error) with `outcome: 'deduped'` logged.
5. Every outcome (`accepted` / `deduped` / `rejected`) is logged with session id, event type, and outcome — the structured trace the specs ask for.

### Aggregation pipeline

- `startAggregationScheduler()` — hourly tick, `runScheduledAggregation()`:
  1. **Today** (UTC) is always recomputed — it's still accumulating events.
  2. Every earlier day within a 48h grace window gets recomputed if it has no prior `SUCCEEDED`
     run, or if any event for that day arrived (`receivedAt`) after the last run's `completedAt`
     (a late arrival makes the stored counts stale).
  3. A day older than 48h is never auto-touched again — only the manual `POST
/api/v1/aggregation/runs` endpoint can correct it.
- `recomputeDailyCounts(day)` — the engine, safe to call for any day:
  1. Inserts an `AggregationRun` row as `RUNNING` **first**, so even a crash mid-run leaves a
     trace.
  2. `groupBy` over raw `PlaybackEvent` rows for that UTC day — the full recount, not incremental.
  3. For each group, upserts into `DailyCount` — using find-then-create/update rather than
     Prisma's `.upsert()`, since `.upsert()` can't target a partial unique index (Postgres error
     `42P10`). A concurrent-create race falls back to update on `P2002`.
  4. On completion, the `AggregationRun` row is marked `SUCCEEDED`/`FAILED`; re-aggregating a day
     always inserts a **new** run row rather than editing the old one.

### Dashboard query

`GET /api/v1/dashboard?startDate&endDate&videoId?&adPlacementId?&advertisementId?` runs two
`prisma.dailyCount.groupBy` queries — never touches `PlaybackEvent` — scoped by a
`video: { userId }` relation filter (the actual per-user isolation) plus the date range and
optional narrowing. `videoId`/`adPlacementId` narrow to one owned video (and, further, one of its
placements); `advertisementId` is mutually exclusive with those two and instead sums across every
placement of one owned advertisement, on any video — the per-ad view an ad's own detail page needs
(`assertOwnsScope` checks whichever of the three were given before the query runs):

- Grouped by `eventType` only, summed across the range → the headline totals.
- Grouped by `[eventDate, eventType]` → the per-day trend series.
- Grouped by `eventType`, limited to rows whose video or placement is retired → the
  `deletedContribution` — the deleted share of every count (impressions, completions, skips,
  clicks, plays, video completions). Retired items stay in the totals — they really happened —
  and this just says how much of each total they account for.

Both get pivoted by the same pure function (`extractDashboardStats` in `dashboard.stats.ts`) into named metrics (`impressions`,
`completions`, `skips`, `clicks`, `videoViews`, `videoCompletions`) plus derived
`completionRate`/`skipRate`/`ctr`/`videoCompletionRate` — each guarded against divide-by-zero
(returns `0`, not `NaN`, with no impressions/views yet).

### Background processes (started in `server.ts`)

All three are `setInterval` loops with a guard that skips a tick while the previous one is still
running:

- `startVideoPoller()` — 5s tick.
- `startAggregationScheduler()` — 1h tick.
- `startRefreshTokenCleanup()` (`lib/refreshTokenCleanup.ts`) — once at startup, then a 1h tick.
  Deletes refresh tokens that expired more than 7 days ago (`deleteExpiredRefreshTokens()`). An
  expired token already gets a 401 before any reuse check, so deleting it changes no sign-in
  outcome; the 7 days keep a login's chain around for investigating a reuse warning. It runs at
  startup too because a free-tier host that sleeps when idle may never reach a long timer.

Graceful shutdown on `SIGTERM`/`SIGINT`: clears all three intervals, lets in-flight requests finish
(`server.close()`), disconnects Prisma, exits.

### External dependency: video hosting (`lib/videoHosting.ts`)

Every video upload, status check and delete goes through one `VideoHostingService` interface
(`types/videoHosting.types.ts`: `initiateUpload`, `getStatus`, `deleteVideo`). `getStatus` returns
the app's own `PROCESSING` / `READY` / `FAILED`, so nothing outside the implementation knows
Cloudinary's response shape. `VIDEO_HOSTING_PROVIDER` picks the implementation:

- **`cloudinary`** (default) — `lib/cloudinaryVideoHosting.ts`, built on the SDK wrappers in
  `lib/cloudinary.ts`. READY means the eager transform's `secure_url` exists; an error on that
  transform means FAILED.
- **`fake`** — `lib/fakeVideoHosting.ts`, a deterministic stand-in for the automated tests.
  `configure()` makes later calls slow (`latencyMs`), erroring, unavailable, or report a given
  status; `reset()` restores a healthy, instant host; `calls` records what the app sent. `env.ts`
  refuses to start with it in production.

Ad creatives don't go through this seam — `uploadAdAsset` in `lib/cloudinary.ts` uploads them
directly, since they have no processing window to track.

`lib/cloudinary.ts` details:

- **Timeout enforcement**: the SDK's own `timeout` option never actually aborts a hung request, so
  `getVideoResource`/`deleteVideoResource` are wrapped in a manual `Promise.race` against a
  rejecting timer.
- **Opt-in DNS workaround**: if `DNS_FALLBACK_SERVERS` is set, a custom `https.Agent` routes
  hostname resolution through explicit DNS servers instead of the OS resolver — for machines whose
  configured resolver is unreliable specifically for Node's connection path. Unset by default.

### Automated tests (`backend/tests/`)

Vitest + Supertest, run with `npm test`. `unit/` covers pure functions; `integration/` runs against
a real Postgres:

- **Test database** — `tests/setup/globalSetup.ts` creates `<POSTGRES_DB>_test` on the same
  server if it's missing and runs `prisma migrate deploy` on it, once per run; `setupEnv.ts` points
  `DATABASE_URL` there and selects the fake video host. Each integration file calls `resetDatabaseBeforeEachTest()`, which empties
  every table except Prisma's migration history before each test, reading the table list from the
  schema. Files run one at a time, since they share the DB.
- **Factories** (`tests/helpers/factories.ts`) insert users, videos, ads, placements and raw
  events directly, and `authHeaderFor(user)` signs a real token — no login round trip. Refresh
  tokens come from `issueRefreshToken`, and `tests/helpers/refreshCookie.ts` reads and sends the
  cookie. `setupEnv.ts` pins `CORS_ORIGIN` to a test origin.
- **Logging** is silent under `NODE_ENV=test`, so test output shows only results.

| File                                                 | Proves                                                                                                                                                                                                                                       |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unit/adPlacements.validators.test.ts`               | Placement rules for every ad type: asset kind, offsets, durations, skip point                                                                                                                                                                |
| `unit/events.schema.test.ts`                         | Event payload shape: ad-scoped `adId`, session id bounds, clock-skew bounds                                                                                                                                                                  |
| `unit/dashboard.stats.test.ts`                       | Stat derivation, missing event types, and every rate's zero-denominator guard                                                                                                                                                                |
| `integration/testDatabase.test.ts`                   | Tests hit the `_test` database, migrations are applied, tables start empty                                                                                                                                                                   |
| `integration/events.dedup.test.ts`                   | The same event sent twice, re-stamped, or 10× concurrently is stored and counted once; distinct events are kept apart                                                                                                                        |
| `integration/events.ingestion.test.ts`               | Out-of-order events are accepted; invalid ones are rejected and never stored                                                                                                                                                                 |
| `integration/aggregation.test.ts`                    | Day recounts are idempotent, late arrivals are picked up, the dashboard reads from `DailyCount`                                                                                                                                              |
| `integration/advertisements.clickThroughUrl.test.ts` | `javascript:`, `data:` and other non-http(s) click-through links are rejected with 400 on create and update                                                                                                                                  |
| `integration/requestContext.test.ts`                 | Every request gets its own server-generated id, whatever the caller sends, and error bodies carry the same id as the header                                                                                                                  |
| `integration/auth.login.test.ts`                     | The right email and password get a token for that user and a refresh cookie with the right flags, storing only its hash in a new family; a wrong password, unknown email or password-less user all get the same 401 and no cookie            |
| `integration/auth.refresh.test.ts`                   | Rotation links old to new in one family; a reuse after 30 s revokes the family; a reuse within 30 s gets an access token and no cookie; of two simultaneous rotations exactly one wins; missing, unknown, revoked and expired tokens get 401 |
| `integration/auth.logout.test.ts`                    | Logout revokes the whole family and always clears the cookie; logout-all revokes every login of that user only, and needs an access token                                                                                                    |
| `integration/auth.origin.test.ts`                    | A foreign `Origin` gets 403 on `/auth` routes before any token is touched; the frontend origin and a missing `Origin` pass                                                                                                                   |
| `integration/authorization.test.ts`                  | 401 without a valid token; 404 on every other user's video, ad, placement and stats, with rows unchanged                                                                                                                                     |
| `integration/videoHosting.upload.test.ts`            | What the admin sees when the host is slow, errors or is unavailable during upload                                                                                                                                                            |
| `integration/videoHosting.processing.test.ts`        | What the admin and player see while status checks fail, recover or time out                                                                                                                                                                  |

---

## Frontend

`frontend/src/`, React 19 + TypeScript (strict) + Vite, React Router v7, antd v6, TanStack Query +
Axios. Folder philosophy: layer folders (`api/`, `lib/`, `components/`, `hooks/`) for cross-cutting
concerns, `features/<name>/{components,hooks}` for page-specific building blocks; the actual
`<Page>` component always lives in `pages/`.

### Routes

| Path                          | Component                        | Access                                                                   |
| ----------------------------- | -------------------------------- | ------------------------------------------------------------------------ |
| `/`                           | `PublicVideosPage`               | Public                                                                   |
| `/play/:videoId`              | `PublicPlayerPage`               | Public                                                                   |
| `/login`                      | `LoginPage`                      | Public (guest-guarded — an already-authed admin is bounced to `/videos`) |
| `/videos`, `/videos/:videoId` | `VideosPage`, `VideoDetailsPage` | Admin                                                                    |
| `/ads`, `/ads/:adId`          | `AdsPage`, `AdDetailsPage`       | Admin                                                                    |
| `/dashboard`                  | `DashboardPage`                  | Admin                                                                    |

All admin routes are wrapped in `<RequireAuth>` (redirects to `/login`, stashing the attempted
destination) and nested under a shared `<Layout>` (sidebar shell).

### Auth

- The access token lives in **`sessionStorage`** (`lib/authToken.ts`), never in `localStorage`:
  it survives a reload, so a reload doesn't mint a new token, and it's gone when the tab closes.
  The refresh token is an `HttpOnly` cookie the page can't read; auth requests send it with
  `withCredentials`.
- `AuthProvider`/`useAuth`: a tab that already holds a token starts `authenticated`. A new tab
  starts `loading` and calls `/auth/refresh` to restore the session from the cookie; route guards
  show a spinner until it answers. `logout()` clears the token and the query cache.
- `axiosInstance`'s response interceptor: a `401` triggers one refresh and a retry of the request.
  All callers share **one in-flight refresh promise** (`refreshAccessToken`), so parallel 401s (or
  StrictMode's double mount) send a single refresh. If the refresh fails, `notifyUnauthorized()`
  — a tiny pub/sub (`authEvents.ts`) — reaches `AuthProvider.logout` from outside the React tree.
- The sidebar has **Log out** (this browser) and **Log out everywhere** (every session).

### Data fetching convention (every hook follows this)

- One shared `axiosInstance` (`baseURL` is `/api/v1`, relative, so every call goes to the app's
  own origin and Vite's dev proxy or nginx forwards it; see [Deployment shape](#deployment-shape)),
  request interceptor attaches the bearer token.
- Query keys: a flat `QueryKeys` object of base segments; each hook composes the full array key
  inline (`[QueryKeys.VIDEOS]`, `[QueryKeys.PLAYBACK_CONFIG, videoId]`).
- Mutations: `onSuccess` invalidates the query keys it affects, then calls `handleAxiosSuccess`
  (toasts the backend's own `message`); `onError` calls `handleAxiosError` (same, for failures).
  No manual cache patching — always invalidate-and-refetch.
- Queries never toast on error — they expose `isError`/`error` for inline `Result`/`Spin` UI
  instead, since a query's default retries could otherwise toast mid-retry for a failure that
  self-resolves.
- Retries: a custom `retry` predicate (`queryClient.ts`) skips retrying any 4xx response outright —
  none of those succeed on a second attempt, and retrying one only piles more requests onto a
  backend that's already rejecting them (concretely, a Render free-tier cold-start 429 burst
  getting worse from the default retry storm). A network failure or a 5xx still gets the default
  retry count.

### List pages: pagination, infinite scroll, search (`VideosPage`, `AdsPage`, `PublicVideosPage`)

Admin `VideosPage`/`AdsPage` hold `page` in a URL search param (`usePaginatedQuery`) and render antd's `Pagination` below
the grid — numbered pages suit a management task (find _this_ item and act on it), and pair cleanly
with the `onSuccess` → `invalidateQueries` pattern every mutation already uses. The public catalog
instead uses TanStack Query's `useInfiniteQuery` (through the shared `useInfinitePaginatedQuery`,
which every scroll-to-load list uses), with an `IntersectionObserver` sentinel
(`useInfiniteScrollTrigger`) at the bottom of `PublicVideosGrid` triggering `fetchNextPage()` — a
better fit for a browsing/discovery page with no mutations and no "page number" worth remembering.

All three pages search through one shared `SearchInput`: it holds what's typed, debounces it via
`useDebouncedValue` (400ms), and reports only the settled term through `onSearch` — so a search
doesn't refetch on every keystroke, and pages never see per-keystroke updates. On the admin pages,
the term lives in the URL (`?search=`, via `usePaginatedQuery`), and setting it drops the page
param in the same URL update — one refetch, from page 1 — and survives a refresh; on the public page, changing
the query key
naturally drops any accumulated pages, so `useInfiniteQuery` restarts from page 1 with no manual
reset needed.

The two admin pages share a `ListPageHeader` (title, count subtitle, primary create action),
then a filter row of `SearchInput` beside an Active / Deleted `Segmented` switch
(a `usePaginatedQuery` filter, `?view=` in the URL like `page`; switching drops the page param so
the other list starts from page 1), then a per-feature `VideosListContent` / `AdsListContent` that renders
whichever of loading / error / empty / grid-with-pagination applies.
Deleted cards (only ever shown under the Deleted tab) drop their status, counts, and actions, and
link to a **read-only** details page:
`DeletedBanner` at the top, no edit/delete/placement management, the existing stats widget for its
history, and every placement it ever had. A deleted video's Cloudinary file
is deleted, so its card and preview show a placeholder rather than a broken thumbnail/player.

### The public player's ad-playback engine (`useVideoPlaybackController`)

The core piece of frontend logic — drives a **single reused `<video>` element** through the whole
ad sequence by swapping its `src`, rather than separate players per ad:

- **Session id**: a per-video id in `sessionStorage` (`getOrCreateSessionId`), reused across a
  page reload by design (so a mid-viewing refresh doesn't fabricate a duplicate impression), kept
  in a ref so a same-tick rotation is visible to event-logging calls immediately.
- **Sequencing**: pre-roll(s) play first (in a "pod" — multiple pre-rolls queue and play in
  sequence, not just the first one), then mid-rolls fire at their configured offset (checked every
  `timeupdate` tick), banners pause the main video for their configured duration and resume it
  afterward — either on their own timer, or earlier if the viewer skips (same `skipAfterSeconds`
  countdown/button pre/mid-roll ads use, via `AdControls`).
- **Replay handling**: there's no in-app "Watch Again" button — a native browser replay is
  _inferred_ (main video reached a natural `ended`, then `play` fires again) and treated as a
  brand-new viewing session: the session id rotates, every "already shown" guard resets, and the
  ad sequence replays from the top. Full reasoning: [DECISIONS.md](DECISIONS.md#playback-session-identity--replay-handling).
- **Events fired**: `VIDEO_STARTED`/`VIDEO_FINISHED` (once each, on the main video), `AD_SHOWN`
  (once per ad, on its first play), `AD_COMPLETED`, `AD_SKIPPED`, `AD_CLICKED` — via
  `navigator.sendBeacon`, not `fetch`/`axios`, so an event still attempts delivery even if the tab
  closes mid-event.
- **Seeking is safe against arbitrary jumps**: the mid-roll/banner checks (`checkForMidRoll`/
  `checkForBanner`) compare the current position against each ad's offset on every `timeupdate`
  tick rather than watching for one specific instant, so landing anywhere via a seek still triggers
  whichever ad is next due, the same as normal playback would.

### Public player presentation (`PrePlayOverlay`, `PlayerControls`)

The native `<video>` element's own chrome is fully replaced, not just skinned:

- **`PrePlayOverlay`**: covers the video until the viewer's first real play. Autoplay is blocked
  without a user gesture, so a pre-roll sits loaded-but-paused on mount — without this, that's a
  blank black box. Shows the video's own Cloudinary-derived thumbnail (gradient fallback for a
  non-Cloudinary source) and a large play button instead.
- **`PlayerControls`**: replaces the native control bar for main-content playback only — ads keep
  using their own non-seekable `AdControls`/`BannerOverlay`. A play/pause toggle, elapsed/total
  time, and a click-and-drag seek track with a small dot marking each ad placement's position,
  YouTube-chapter-marker style. This exists because the native scrubber has no way to draw
  anything on top of it — the only way to show ad positions directly on a seekable timeline is to
  own the timeline.

### Thumbnails (`lib/videoThumbnail.ts`, `components/VideoThumbnail`)

`getVideoThumbnailUrl` derives a still-frame JPG from a Cloudinary-hosted video's own URL via
Cloudinary's URL-based transforms (`so_1,w_400,h_225,c_fill` — grabs the 1-second frame, since 0s
is often black/mid-fade) — no extra upload, storage, or backend call. It returns `null` for a
non-Cloudinary URL.

`VideoThumbnail` wraps it for any video URL: the Cloudinary JPG where available, otherwise a muted,
non-interactive `<video preload="metadata">` at `#t=1`, which the browser loads just far enough to
draw the same 1-second frame — so an externally hosted ad still gets a real preview. It's used for
ad creatives (`AdsGrid`, `AdPlacementsList`) and the videos in an ad's "Placed on" list
(`AdPlacementVideosList`). The main-video callers (`VideosGrid`, `PublicVideosGrid`,
`PrePlayOverlay`) call `getVideoThumbnailUrl` directly — uploaded videos are always on Cloudinary
— and fall back to a fixed brand-color gradient tile when there's no frame (a still-processing or
deleted video).

### Dashboard features

`DashboardFilters` (two independent `DatePicker`s, not antd's two-month `RangePicker`) →
`useDashboardDateRange` (state lives in the URL's `?startDate=&endDate=`, so it survives a refresh
and is shareable) → `useDashboardStatsQuery` → `DashboardStatsGrid` (KPI tiles, split into "Ad
performance" vs "Video engagement", each with a narrative caption rather than a bare number),
`DashboardTrendChart`/`VideoTrendChart` (impressions/completions/skips/clicks and plays/video-
completions, as line charts), `DashboardRateBreakdown` (completion rate / skip rate / CTR, ranked),
`DashboardOutcomeBreakdown`/`VideoOutcomeBreakdown` (completed/skipped/"no outcome yet" and
finished/left-early donuts, CTR overlaid in the ad donut's own hollow center since a click isn't
mutually exclusive with completing or skipping and so can't be one of its slices).
When deleted items contributed to the range, every `DashboardStatsGrid` tile splits its total
into active vs deleted: a thin bar (active in the tile's accent, deleted muted) and a legend
("555 active · 311 deleted"). With no deleted contribution, the tiles show the plain total only.

A video or ad's own detail page adds a narrower, per-item view of the same data:
`VideoStatsWidget`/`AdStatsWidget` (plays-or-impressions with a sparkline, completion/skip/CTR
rates, a pickable 7/30/90-day range) call the same `useDashboardStatsQuery` with its `videoId`/
`advertisementId` filter — no new backend endpoint. Each placement row in `AdPlacementsList`/
`AdPlacementVideosList` additionally shows its own inline stats via the shared
`AdPlacementRowStat`, and its real creative thumbnail, ad-type tag (`AdTypeTag`), and "plays at"/
skip-or-duration chips in place of a single plain-text line.

---

## Deployment shape

**The browser only ever talks to the frontend's origin.** The frontend container's nginx serves
the built SPA and forwards every `/api/...` request to the backend
(`frontend/nginx.conf.template`). The refresh cookie is `SameSite=Lax`, so the browser only sends
it to the site that set it; with every call on one origin, it always does. Two `*.onrender.com`
services would be different sites (`onrender.com` is a public suffix), so calling the backend's
own URL from the browser would lose the cookie.

nginx reads the backend's address from `BACKEND_URL` when the container starts; without a valid
`http(s)://` value the container stops before nginx runs (`frontend/docker/05-require-backend-url.sh`),
so a platform keeps the previous deploy. It's a runtime setting read by nginx, not a `VITE_` build
variable — the bundle itself never knows the backend's address. nginx looks the backend's IP up
again every 30 s, streams uploads through (up to 110 MB, above the 100 MB video limit), and waits
up to 5 minutes for a response, which covers a slow upload or a sleeping backend waking up.

**Local:** `docker-compose.yml` — Postgres + backend (Node, compiled JS) + frontend (nginx), with
`BACKEND_URL=http://backend:<port>` over Compose's network and `TRUST_PROXY=1` for nginx. The
backend's port is still published to the host, for the Vite dev server's proxy and for tools.

**Production (e.g. Render):** the two containers are two services, built from the same
Dockerfiles. The frontend service sets `BACKEND_URL` to the backend service's public URL. The
backend sets `CORS_ORIGIN`, `FRONTEND_URL` and `OAUTH_REDIRECT_BASE_URL` to the frontend's
origin, since that is the only one the browser sees.

`TRUST_PROXY` is how many hops Express skips, from the right of `x-forwarded-for`, to reach the
visitor, so rate limiting keys on the real client IP. On Render it is **7**: Cloudflare, Render's
internal network and Render's in-container proxy in front of the frontend, then nginx's outgoing
address, then Cloudflare and Render's internal network in front of the backend. A visitor's own
`x-forwarded-for` lands to the left of all of these, so it can't change the result. If Render's
routing changes, recount from a `request completed` line in the backend's access log: the
visitor's IP must be the 7th entry from the right.

```
                      docker-compose.yml (local)

    ┌────────┐  page load    ┌──────────┐
    │ browser│──and /api────▶│ frontend │  (nginx: static files, /api forwarded)
    └────────┘  (localhost)  └────┬─────┘
                                  │ /api
                             ┌────▼─────┐  ┌─────────┐
                             │ backend  │──│ postgres│
                             └──────────┘  └─────────┘

                        Render (production)

    ┌────────┐  page load    ┌──────────────┐
    │ browser│──and /api────▶│ frontend     │  (nginx: static files, /api forwarded)
    └────────┘  (frontend's  │ Web Service  │
                 public URL) └──────┬───────┘
                                    │ /api, to BACKEND_URL
                             ┌──────▼───────┐
                             │ backend      │
                             │ Web Service  │
                             └──────────────┘
```
