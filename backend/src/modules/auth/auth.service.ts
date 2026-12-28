import { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../lib/prisma';
import { generateRefreshToken, hashRefreshToken } from '../../lib/refreshToken';
import {
  EXPIRED_REFRESH_TOKEN_RETENTION_MS,
  REFRESH_TOKEN_TTL_MS,
} from '../../constants/auth.constants';
import type {
  IssuedRefreshToken,
  IssueRefreshTokenInput,
  RotatableRefreshToken,
} from '../../types/auth.types';

// Thrown inside the rotation transaction only to roll it back - never leaves this file.
class RotationRaceLostError extends Error {}

/**
 * @description Creates a refresh token row and returns the raw token for the cookie. Only its hash
 * is stored. Pass a transaction client as `db` to create it inside a rotation's transaction.
 */
export const issueRefreshToken = async (
  { userId, familyId, userAgent }: IssueRefreshTokenInput,
  db: Prisma.TransactionClient = prisma,
): Promise<IssuedRefreshToken> => {
  const token = generateRefreshToken();
  const { id } = await db.refreshToken.create({
    data: {
      userId,
      familyId,
      tokenHash: hashRefreshToken(token),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
      userAgent,
    },
    select: { id: true },
  });
  return { id, token };
};

/**
 * @description Looks up the row for a raw refresh token by its hash, with its successor's creation
 * time - that's when it was rotated, which the grace window is measured from.
 */
export const findRefreshToken = (token: string) =>
  prisma.refreshToken.findUnique({
    where: { tokenHash: hashRefreshToken(token) },
    include: { replacedBy: { select: { createdAt: true } } },
  });

/**
 * @description Replaces a current refresh token with a new one in the same family, or returns null
 * if another request rotated it first. The conditional update is what makes two simultaneous
 * refreshes safe: only one can flip replacedById from null, and the loser's successor is rolled back.
 */
export const rotateRefreshToken = async (
  storedToken: RotatableRefreshToken,
  userAgent?: string,
): Promise<IssuedRefreshToken | null> => {
  try {
    return await prisma.$transaction(async (tx) => {
      // Successor first - replacedById is a foreign key, so the row it points at must exist
      const successor = await issueRefreshToken(
        { userId: storedToken.userId, familyId: storedToken.familyId, userAgent },
        tx,
      );
      const { count } = await tx.refreshToken.updateMany({
        where: { id: storedToken.id, replacedById: null, revokedAt: null },
        data: { replacedById: successor.id },
      });
      if (count === 0) {
        throw new RotationRaceLostError();
      }
      return successor;
    });
  } catch (error) {
    if (error instanceof RotationRaceLostError) {
      return null;
    }
    throw error;
  }
};

/**
 * @description Revokes every still-active token from one login, so a stolen copy and the real one
 * both stop working.
 */
export const revokeRefreshTokenFamily = (familyId: string) =>
  prisma.refreshToken.updateMany({
    where: { familyId, revokedAt: null },
    data: { revokedAt: new Date() },
  });

/**
 * @description Revokes every still-active token the user has, across all logins and devices.
 */
export const revokeAllRefreshTokensForUser = (userId: string) =>
  prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });

/**
 * @description Deletes refresh tokens that expired more than the retention period ago and returns
 * how many it removed. An expired token is already rejected before any reuse check, so deleting
 * it changes no sign-in outcome.
 */
export const deleteExpiredRefreshTokens = async (now: Date = new Date()): Promise<number> => {
  const { count } = await prisma.refreshToken.deleteMany({
    where: { expiresAt: { lt: new Date(now.getTime() - EXPIRED_REFRESH_TOKEN_RETENTION_MS) } },
  });
  return count;
};
