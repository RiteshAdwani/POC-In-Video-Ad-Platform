import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import { StatusCodes } from 'http-status-codes';
import bcrypt from 'bcryptjs';
import { prisma } from '../../lib/prisma';
import { signAccessToken } from '../../lib/jwt';
import { UnauthorizedError } from '../../errors/AppError';
import { ErrorMessages } from '../../constants/errorMessages.constants';
import { ApiSuccessMessages } from '../../constants/apiSuccessMessages.constants';
import {
  REFRESH_TOKEN_COOKIE_NAME,
  REFRESH_TOKEN_COOKIE_OPTIONS,
  REFRESH_TOKEN_REUSE_GRACE_MS,
} from '../../constants/auth.constants';
import { loginSchema } from './auth.schema';
import {
  findRefreshToken,
  issueRefreshToken,
  revokeAllRefreshTokensForUser,
  revokeRefreshTokenFamily,
  rotateRefreshToken,
} from './auth.service';

/**
 * @description Verifies a user's credentials, issues an access token, and sets the refresh cookie.
 */
export const login: RequestHandler = async (req, res) => {
  // Extract credentials from req body
  const { email, password } = loginSchema.parse(req.body);

  // Fetch user from DB
  const user = await prisma.user.findUnique({ where: { email } });

  // Check if password matches - a user without a password (e.g. joined with Google) never does
  const passwordMatches = user?.passwordHash
    ? await bcrypt.compare(password, user.passwordHash)
    : false;

  if (!user || !passwordMatches) {
    throw new UnauthorizedError(ErrorMessages.INVALID_CREDENTIALS);
  }

  // Sign the access token
  const accessToken = signAccessToken({ userId: user.id });

  // Every login starts its own family, so revoking one device's chain leaves the others alone
  const { token } = await issueRefreshToken({
    userId: user.id,
    familyId: randomUUID(),
    userAgent: req.header('User-Agent'),
  });
  res.cookie(REFRESH_TOKEN_COOKIE_NAME, token, REFRESH_TOKEN_COOKIE_OPTIONS);

  res.json({ data: { accessToken }, message: ApiSuccessMessages.LOGIN_SUCCESSFUL });
};

/**
 * @description Swaps the refresh cookie for a new one plus a new access token.
 */
export const refresh: RequestHandler = async (req, res) => {
  const presentedToken: string | undefined = req.cookies[REFRESH_TOKEN_COOKIE_NAME];
  if (!presentedToken) {
    throw new UnauthorizedError(ErrorMessages.MISSING_REFRESH_TOKEN);
  }

  // Unknown, revoked or expired - clear the cookie so the browser stops sending a dead token
  const storedToken = await findRefreshToken(presentedToken);
  if (!storedToken || storedToken.revokedAt || storedToken.expiresAt <= new Date()) {
    res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, REFRESH_TOKEN_COOKIE_OPTIONS);
    throw new UnauthorizedError(ErrorMessages.INVALID_REFRESH_TOKEN);
  }

  // The current token: swap it for a new one, unless a simultaneous request just beat us to it
  if (!storedToken.replacedById) {
    const successor = await rotateRefreshToken(storedToken, req.header('User-Agent'));
    if (successor) {
      res.cookie(REFRESH_TOKEN_COOKIE_NAME, successor.token, REFRESH_TOKEN_COOKIE_OPTIONS);
      const accessToken = signAccessToken({ userId: storedToken.userId });
      res
        .status(StatusCodes.OK)
        .json({ data: { accessToken }, message: ApiSuccessMessages.TOKEN_REFRESHED });
      return;
    }
  }

  // Already rotated - by another tab moments ago, or by someone holding a copy. No successor
  // loaded means we just lost the race above, so it was rotated a moment ago.
  const rotatedAt = storedToken.replacedBy?.createdAt;
  const isWithinGrace =
    !rotatedAt || Date.now() - rotatedAt.getTime() <= REFRESH_TOKEN_REUSE_GRACE_MS;

  if (!isWithinGrace) {
    // Two holders of one token - we can't tell which is the thief, so neither keeps the session
    await revokeRefreshTokenFamily(storedToken.familyId);
    req.log.warn(
      { userId: storedToken.userId, familyId: storedToken.familyId },
      'Refresh token reuse detected - family revoked',
    );
    res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, REFRESH_TOKEN_COOKIE_OPTIONS);
    throw new UnauthorizedError(ErrorMessages.INVALID_REFRESH_TOKEN);
  }

  // A second tab racing the first: new access token only. No new cookie - the browser already
  // got the successor from the other tab's response, and the tabs share one cookie jar.
  const accessToken = signAccessToken({ userId: storedToken.userId });
  res
    .status(StatusCodes.OK)
    .json({ data: { accessToken }, message: ApiSuccessMessages.TOKEN_REFRESHED });
};

/**
 * @description Ends this browser's session: revokes its token family and clears the cookie.
 */
export const logout: RequestHandler = async (req, res) => {
  // No cookie or an unknown token still logs out - the goal state (signed out) already holds
  const presentedToken: string | undefined = req.cookies[REFRESH_TOKEN_COOKIE_NAME];
  const storedToken = presentedToken ? await findRefreshToken(presentedToken) : null;
  if (storedToken) {
    await revokeRefreshTokenFamily(storedToken.familyId);
  }

  res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, REFRESH_TOKEN_COOKIE_OPTIONS);
  res.status(StatusCodes.OK).json({ data: null, message: ApiSuccessMessages.LOGGED_OUT });
};

/**
 * @description Ends every session the user has, on every device. Their access tokens still work
 * until they expire - at most one access-token lifetime - since a JWT can't be revoked.
 */
export const logoutAll: RequestHandler = async (req, res) => {
  await revokeAllRefreshTokensForUser(req.user!.id);

  res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, REFRESH_TOKEN_COOKIE_OPTIONS);
  res
    .status(StatusCodes.OK)
    .json({ data: null, message: ApiSuccessMessages.LOGGED_OUT_EVERYWHERE });
};
