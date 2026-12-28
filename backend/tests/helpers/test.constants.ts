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
// Signs the OAuth state cookie in tests - any value works, it just has to be set.
export const TEST_COOKIE_SECRET = 'test-cookie-secret';
// The fake Google server the OAuth tests sign in against - a fixed port, so the issuer URL can be
// set before the app reads its env.
export const TEST_FAKE_GOOGLE_PORT = 8765;
export const TEST_FAKE_GOOGLE_HOST = 'localhost';
export const TEST_GOOGLE_ISSUER_URL = `http://${TEST_FAKE_GOOGLE_HOST}:${TEST_FAKE_GOOGLE_PORT}`;
export const TEST_FAKE_GOOGLE_KEY_ALGORITHM = 'RS256';
export const TEST_GOOGLE_PROVIDER = 'google';
export const TEST_GOOGLE_CLIENT_ID = 'test-google-client-id';
export const TEST_GOOGLE_CLIENT_SECRET = 'test-google-client-secret';
// Where the callback sends the browser back to - the test frontend.
export const TEST_FRONTEND_CALLBACK_URL = 'http://app.framecue.test/auth/callback';
// The Google endpoint /start sends the browser to, and the callback Google is told to return to.
export const TEST_FAKE_GOOGLE_AUTHORIZE_URL = `${TEST_GOOGLE_ISSUER_URL}/authorize`;
export const TEST_GOOGLE_REDIRECT_URI = 'http://localhost:8000/api/v1/auth/oauth/google/callback';
// Written out rather than read from the app's constants, so a wrong path or flag fails the test.
export const TEST_OAUTH_STATE_COOKIE_ATTRIBUTES = [
  'HttpOnly',
  'Secure',
  'SameSite=Lax',
  'Path=/api/v1/auth/oauth',
];
// How Express deletes a cookie: an expiry date long past.
export const TEST_COOKIE_DELETED_EXPIRES = 'Expires=Thu, 01 Jan 1970 00:00:00 GMT';
// Values that break one check each in the OAuth callback.
export const TEST_UNLINKED_GOOGLE_SUB = 'google-account-nobody-linked';
export const TEST_GOOGLE_NEW_EMAIL = 'new-address@example.test';
export const TEST_FORGED_OAUTH_STATE = 'forged-state';
export const TEST_WRONG_NONCE = 'wrong-nonce';
export const TEST_OTHER_CLIENT_ID = 'some-other-app';
export const TEST_WRONG_ISSUER_URL = 'https://not-google.example';
// How long ago the "expired" ID token ran out - far past any clock-skew allowance.
export const TEST_ID_TOKEN_EXPIRED_AGO_SECONDS = 60 * 60;
export const TEST_UNKNOWN_OAUTH_PROVIDER = 'yahoo';
// A refresh token value no row was ever issued for.
export const TEST_UNKNOWN_REFRESH_TOKEN = 'never-issued-refresh-token';
// How far in the past a token's expiry is moved, for "expired token" tests.
export const TEST_EXPIRED_AGO_MS = 1000;
// Expiry dates for cleanup tests, relative to the run's time: well past the 7-day retention, just
// inside it, and an hour from now (still current).
export const TEST_EXPIRED_LONG_AGO_MS = 30 * 24 * 60 * 60 * 1000;
export const TEST_EXPIRED_RECENTLY_MS = 24 * 60 * 60 * 1000;
export const TEST_EXPIRES_SOON_MS = 60 * 60 * 1000;
// A fixed cleanup run time and the retention, written out so a changed retention fails the test.
export const TEST_CLEANUP_RUN_AT = new Date('2026-06-01T12:00:00.000Z');
export const TEST_REFRESH_TOKEN_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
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
  authProviders: () => '/api/v1/auth/providers',
  oauthStart: (provider: string) => `/api/v1/auth/oauth/${provider}/start`,
  oauthCallback: (provider: string) => `/api/v1/auth/oauth/${provider}/callback`,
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

// Secrets sent through the access-log tests - none may appear in a log line.
export const TEST_LOGGED_OAUTH_CODE = 'oauth-code-that-must-not-be-logged';
export const TEST_LOGGED_STATE = 'state-that-may-be-logged';
export const TEST_LOGGED_COOKIE_VALUE = 'cookie-value-that-must-not-be-logged';
export const TEST_LOGGED_BEARER_TOKEN = 'Bearer access-token-that-must-not-be-logged';
export const TEST_LOG_CENSOR = '[REDACTED]';
export const TEST_ACCESS_LOG_PATH = '/oauth/callback';
export const TEST_LOG_LEVEL = 'info';

// How long the fake host takes to answer in the "slow host" tests.
export const TEST_SLOW_HOST_LATENCY_MS = 400;
