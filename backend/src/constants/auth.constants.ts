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
