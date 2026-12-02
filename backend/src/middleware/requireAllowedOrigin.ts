import type { RequestHandler } from 'express';
import { env } from '../config/env';
import { ForbiddenError } from '../errors/AppError';
import { ErrorMessages } from '../constants/errorMessages.constants';

/**
 * @description Rejects an /auth request whose Origin header isn't in CORS_ORIGIN, so another site
 * can't make the browser send the refresh cookie on its behalf. A missing Origin is allowed:
 * browsers always send one on these POSTs, so only non-browser clients (no cookies to abuse) omit it.
 */
export const requireAllowedOrigin: RequestHandler = (req, _res, next) => {
  const origin = req.header('Origin');
  if (origin && !env.CORS_ORIGIN.includes(origin)) {
    throw new ForbiddenError(ErrorMessages.ORIGIN_NOT_ALLOWED);
  }
  next();
};
