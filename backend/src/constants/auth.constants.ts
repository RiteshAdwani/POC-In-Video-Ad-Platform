import type { CookieOptions } from 'express';
import { ApiRoutePrefixes } from './apiRoutes.constants';

export const BEARER_PREFIX = 'Bearer ';
export const SECONDS_PER_MINUTE = 60;

export const REFRESH_TOKEN_COOKIE_NAME = 'refresh_token';
export const REFRESH_TOKEN_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
// Shared by every set and clear of the cookie - the browser treats a different path as a different cookie.
export const REFRESH_TOKEN_COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: ApiRoutePrefixes.AUTH,
  maxAge: REFRESH_TOKEN_TTL_MS,
};
// 32 random bytes = 256 bits, far too many to guess.
export const REFRESH_TOKEN_BYTES = 32;
// How long after rotation the old token counts as a second tab, not as reuse.
export const REFRESH_TOKEN_REUSE_GRACE_MS = 30 * 1000;
// Expired refresh tokens are kept this long before cleanup deletes them, to investigate an incident.
export const EXPIRED_REFRESH_TOKEN_RETENTION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
// Hourly, plus once at startup - a sleeping free-tier host may never reach a daily timer.
export const REFRESH_TOKEN_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
