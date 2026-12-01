import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { UnauthorizedError } from '../errors/AppError';
import { ErrorMessages } from '../constants/errorMessages.constants';
import { SECONDS_PER_MINUTE } from '../constants/auth.constants';
import type { AccessTokenPayload } from '../types/auth.types';

/**
 * @description Signs a new access token for a user, valid for ACCESS_TOKEN_TTL_MINUTES.
 */
export const signAccessToken = (payload: AccessTokenPayload): string =>
  jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.ACCESS_TOKEN_TTL_MINUTES * SECONDS_PER_MINUTE,
  });

/**
 * @description Verifies an access token and returns its payload, or throws UnauthorizedError.
 */
export const verifyAuthToken = (token: string): AccessTokenPayload => {
  try {
    return jwt.verify(token, env.JWT_SECRET) as AccessTokenPayload;
  } catch {
    throw new UnauthorizedError(ErrorMessages.INVALID_ACCESS_TOKEN);
  }
};
