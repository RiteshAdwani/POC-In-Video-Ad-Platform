import { createHash, randomBytes } from 'node:crypto';
import { REFRESH_TOKEN_BYTES } from '../constants/auth.constants';

/**
 * @description Creates a new opaque refresh token - random bytes, not a JWT, since the database
 * row is what makes it valid.
 */
export const generateRefreshToken = (): string =>
  randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');

/**
 * @description SHA-256 of a refresh token, the only form stored. A plain hash is enough (no
 * bcrypt) because the token is already 256 random bits, so it can't be brute-forced.
 */
export const hashRefreshToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');
