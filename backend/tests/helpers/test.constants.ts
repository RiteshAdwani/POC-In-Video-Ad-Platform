import { randomUUID } from 'node:crypto';

// Appended to the dev database's name - the tests truncate every table, so they get their own.
export const TEST_DATABASE_SUFFIX = '_test';

// Every table in this schema is emptied before each integration test, except Prisma's own record
// of applied migrations - wiping that would make the next run re-apply them all and fail.
export const TEST_DATABASE_SCHEMA = 'public';
export const TEST_MIGRATIONS_TABLE = '_prisma_migrations';

// Factory defaults - a READY two-minute video, so placements and events are valid against it.
export const TEST_VIDEO_DURATION_SECONDS = 120;
export const TEST_PLAYBACK_URL = 'https://fake-video-host.test/videos/ready.mp4';
export const TEST_IMAGE_ASSET_URL = 'https://fake-video-host.test/ads/banner.png';
export const TEST_VIDEO_ASSET_URL = 'https://fake-video-host.test/ads/spot.mp4';
export const TEST_CLICK_THROUGH_URL = 'https://advertiser.test/landing';

// Prisma's CLI entry, run with node directly - no shell and no PATH lookup for npx.
export const TEST_PRISMA_CLI_ENTRY = 'prisma/build/index.js';
export const TEST_MIGRATE_DEPLOY_ARGS = ['migrate', 'deploy'];

// Fixed ids for schema-only tests, where no row needs to exist.
export const TEST_VIDEO_ID = '11111111-1111-4111-8111-111111111111';
export const TEST_AD_ID = '22222222-2222-4222-8222-222222222222';

// Viewer sessions sending events - two, for "same event from different viewers" tests.
export const TEST_SESSION_ID = 'session-1';
export const TEST_OTHER_SESSION_ID = 'session-2';

// An id no row will ever have - for "doesn't exist" requests.
export const TEST_UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

// Login credentials, random per run - tests only need them consistent, never a known value.
// Bcrypt's minimum cost keeps hashing fast; the real cost is irrelevant to tests.
export const TEST_PASSWORD = randomUUID();
export const TEST_WRONG_PASSWORD = randomUUID();
export const TEST_UNKNOWN_EMAIL = 'nobody@example.test';
export const TEST_BCRYPT_ROUNDS = 4;
export const TEST_USER_AGENT = 'FrameCue-Test-Browser/1.0';
// The frontend origin the tests run with, and a site that must never be let in.
export const TEST_ALLOWED_ORIGIN = 'http://app.framecue.test';
export const TEST_FOREIGN_ORIGIN = 'https://evil.example';
// A refresh token value no row was ever issued for.
export const TEST_UNKNOWN_REFRESH_TOKEN = 'never-issued-refresh-token';
// How far in the past a token's expiry is moved, for "expired token" tests.
export const TEST_EXPIRED_AGO_MS = 1000;
// How long ago a token is made to look rotated, for reuse tests - well past the 30 s grace window.
export const TEST_ROTATED_LONG_AGO_MS = 5 * 60 * 1000;

// Written out rather than read from the app's constants, so a wrong path or flag fails the test.
export const TEST_REFRESH_COOKIE_ATTRIBUTES = [
  'HttpOnly',
  'Secure',
  'SameSite=Lax',
  'Path=/api/v1/auth',
];

// Endpoints the integration tests call.
export const TestApiPaths = {
  health: () => '/health',
  login: () => '/api/v1/auth/login',
  refresh: () => '/api/v1/auth/refresh',
  logout: () => '/api/v1/auth/logout',
  logoutAll: () => '/api/v1/auth/logout-all',
  events: () => '/api/v1/public/events',
  dashboard: () => '/api/v1/dashboard',
  videos: () => '/api/v1/videos',
  advertisements: () => '/api/v1/advertisements',
  aggregation: () => '/api/v1/aggregation',
  playback: (videoId: string) => `/api/v1/public/videos/${videoId}/playback`,
} as const;

// How many identical events the concurrency test fires at once.
export const TEST_DUPLICATE_BURST_SIZE = 10;
// How many tabs refresh with the same token at the same moment.
export const TEST_CONCURRENT_REFRESH_COUNT = 2;

// A fixed, already-closed day for aggregation tests, and an instant in the middle of it.
export const TEST_AGGREGATED_DAY = '2026-01-15';
export const TEST_AGGREGATED_DAY_NOON = new Date(`${TEST_AGGREGATED_DAY}T12:00:00.000Z`);

// A tiny buffer posted as the "video" file - multer only checks its mime type, and the fake host
// never reads its contents.
export const TEST_VIDEO_FILE = {
  buffer: Buffer.from('fake video bytes'),
  filename: 'clip.mp4',
  contentType: 'video/mp4',
};

// A tiny "image" posted as an ad's creative - multer only checks its mime type.
export const TEST_IMAGE_FILE = {
  buffer: Buffer.from('fake image bytes'),
  filename: 'banner.png',
  contentType: 'image/png',
};

// Click-through links the API must refuse: only http and https are allowed.
export const TEST_DISALLOWED_CLICK_THROUGH_URLS = [
  'javascript:alert(1)',
  'JavaScript:alert(1)',
  'data:text/html,<script>alert(1)</script>',
  'vbscript:msgbox(1)',
  'ftp://advertiser.test/landing',
];
export const TEST_HTTP_CLICK_THROUGH_URL = 'http://advertiser.test/landing';
export const TEST_NEW_AD_TITLE = 'New banner';

// Ids a caller might send as X-Request-Id - a valid one and invalid ones. The API uses neither.
export const TEST_REQUEST_ID = '33333333-3333-4333-8333-333333333333';
export const TEST_INVALID_REQUEST_IDS = [
  'not-a-uuid',
  `${TEST_REQUEST_ID}-extra`,
  '<script>alert(1)</script>',
];
export const TEST_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// How long the fake host takes to answer in the "slow host" tests.
export const TEST_SLOW_HOST_LATENCY_MS = 400;
