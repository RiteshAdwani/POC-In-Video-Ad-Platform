import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { prisma } from '../../src/lib/prisma';
import { verifyAuthToken } from '../../src/lib/jwt';
import { hashRefreshToken } from '../../src/lib/refreshToken';
import { issueRefreshToken, rotateRefreshToken } from '../../src/modules/auth/auth.service';
import { ErrorMessages } from '../../src/constants/errorMessages.constants';
import { resetDatabaseBeforeEachTest } from '../setup/resetDatabaseBeforeEachTest';
import { createUser } from '../helpers/factories';
import {
  clearsRefreshCookie,
  refreshCookieHeader,
  refreshSetCookieFrom,
  refreshTokenFrom,
} from '../helpers/refreshCookie';
import {
  TestApiPaths,
  TEST_CONCURRENT_REFRESH_COUNT,
  TEST_EXPIRED_AGO_MS,
  TEST_ROTATED_LONG_AGO_MS,
  TEST_UNKNOWN_REFRESH_TOKEN,
} from '../helpers/test.constants';

/**
 * @description A user with one fresh refresh token, as if they had just logged in.
 */
const createUserWithRefreshToken = async () => {
  const user = await createUser();
  const issued = await issueRefreshToken({ userId: user.id, familyId: randomUUID() });
  return { user, ...issued };
};

/**
 * @description Back-dates a rotation, as if the token's successor was issued long ago - so
 * presenting the old token again is reuse, not a second tab.
 */
const backdateRotation = async (oldTokenId: string) => {
  const { replacedById } = await prisma.refreshToken.findUniqueOrThrow({
    where: { id: oldTokenId },
  });
  await prisma.refreshToken.update({
    where: { id: replacedById! },
    data: { createdAt: new Date(Date.now() - TEST_ROTATED_LONG_AGO_MS) },
  });
};

/**
 * @description Calls /auth/refresh the way the browser does, with the token in the cookie.
 */
const refresh = (token?: string) => {
  const call = request(app).post(TestApiPaths.refresh());
  return token ? call.set('Cookie', refreshCookieHeader(token)) : call;
};

describe('POST /auth/refresh', () => {
  resetDatabaseBeforeEachTest();

  describe('rotates a current token', () => {
    it('returns an access token for its user and a new refresh cookie', async () => {
      const { user, token } = await createUserWithRefreshToken();

      const response = await refresh(token).expect(200);

      expect(verifyAuthToken(response.body.data.accessToken).userId).toBe(user.id);
      const newToken = refreshTokenFrom(response);
      expect(newToken).toBeDefined();
      expect(newToken).not.toBe(token);
    });

    it('links the old token to its successor in the same family', async () => {
      const { id, token } = await createUserWithRefreshToken();

      const response = await refresh(token).expect(200);

      const oldRow = await prisma.refreshToken.findUniqueOrThrow({ where: { id } });
      const newRow = await prisma.refreshToken.findUniqueOrThrow({
        where: { tokenHash: hashRefreshToken(refreshTokenFrom(response)!) },
      });
      expect(oldRow.replacedById).toBe(newRow.id);
      expect(newRow).toMatchObject({
        familyId: oldRow.familyId,
        replacedById: null,
        revokedAt: null,
      });
    });

    it('lets the new token refresh in turn', async () => {
      const { token } = await createUserWithRefreshToken();

      const first = await refresh(token).expect(200);
      const second = await refresh(refreshTokenFrom(first)!).expect(200);

      expect(refreshTokenFrom(second)).toBeDefined();
      expect(await prisma.refreshToken.count()).toBe(3);
    });
  });

  describe('treats an old token reused within the grace window as a second tab', () => {
    it('returns an access token but sets no new cookie', async () => {
      const { user, token } = await createUserWithRefreshToken();
      await refresh(token).expect(200);

      const response = await refresh(token).expect(200);

      expect(verifyAuthToken(response.body.data.accessToken).userId).toBe(user.id);
      expect(refreshSetCookieFrom(response)).toBeUndefined();
    });

    it('keeps the family active and the chain unforked', async () => {
      const { id, token } = await createUserWithRefreshToken();
      const { familyId } = await prisma.refreshToken.findUniqueOrThrow({ where: { id } });
      await refresh(token).expect(200);

      await refresh(token).expect(200);

      const family = await prisma.refreshToken.findMany({ where: { familyId } });
      expect(family).toHaveLength(2);
      expect(family.every((row) => row.revokedAt === null)).toBe(true);
    });

    // Both calls rotate the same stale read, as two requests do when both read the row before
    // either writes - only the conditional update decides the winner.
    it('lets only one of two simultaneous rotations of one token win', async () => {
      const { id } = await createUserWithRefreshToken();
      const storedToken = await prisma.refreshToken.findUniqueOrThrow({ where: { id } });

      const results = await Promise.all(
        Array.from({ length: TEST_CONCURRENT_REFRESH_COUNT }, () =>
          rotateRefreshToken(storedToken),
        ),
      );

      expect(results.filter((result) => result !== null)).toHaveLength(1);
      expect(await prisma.refreshToken.count({ where: { familyId: storedToken.familyId } })).toBe(
        2,
      );
    });

    it('lets two simultaneous refreshes with one token both succeed, rotating it once', async () => {
      const { id, token } = await createUserWithRefreshToken();
      const { familyId } = await prisma.refreshToken.findUniqueOrThrow({ where: { id } });

      const responses = await Promise.all(
        Array.from({ length: TEST_CONCURRENT_REFRESH_COUNT }, () => refresh(token)),
      );

      expect(responses.map((response) => response.status)).toEqual([200, 200]);
      expect(responses.filter((response) => refreshTokenFrom(response))).toHaveLength(1);
      expect(await prisma.refreshToken.count({ where: { familyId } })).toBe(2);
    });
  });

  describe('detects reuse of an already-rotated token', () => {
    it('rejects it, clears the cookie and revokes the whole family', async () => {
      const { id, token } = await createUserWithRefreshToken();
      const { familyId } = await prisma.refreshToken.findUniqueOrThrow({ where: { id } });
      await refresh(token).expect(200);
      await backdateRotation(id);

      const response = await refresh(token).expect(401);

      expect(response.body.message).toBe(ErrorMessages.INVALID_REFRESH_TOKEN);
      expect(clearsRefreshCookie(response)).toBe(true);
      const activeInFamily = await prisma.refreshToken.count({
        where: { familyId, revokedAt: null },
      });
      expect(activeInFamily).toBe(0);
    });

    it('locks out the newest token too, since the server cannot tell who the thief is', async () => {
      const { id, token } = await createUserWithRefreshToken();
      const rotated = await refresh(token).expect(200);
      await backdateRotation(id);
      await refresh(token).expect(401);

      await refresh(refreshTokenFrom(rotated)!).expect(401);
    });

    it("leaves the user's other logins alone", async () => {
      const { user, id, token } = await createUserWithRefreshToken();
      const otherLogin = await issueRefreshToken({ userId: user.id, familyId: randomUUID() });
      await refresh(token).expect(200);
      await backdateRotation(id);
      await refresh(token).expect(401);

      await refresh(otherLogin.token).expect(200);
    });
  });

  describe('rejects with 401', () => {
    it('when there is no refresh cookie', async () => {
      const response = await refresh().expect(401);

      expect(response.body.message).toBe(ErrorMessages.MISSING_REFRESH_TOKEN);
    });

    it('and clears the cookie for a token that was never issued', async () => {
      const response = await refresh(TEST_UNKNOWN_REFRESH_TOKEN).expect(401);

      expect(response.body.message).toBe(ErrorMessages.INVALID_REFRESH_TOKEN);
      expect(clearsRefreshCookie(response)).toBe(true);
    });

    it('and clears the cookie for a revoked token', async () => {
      const { id, token } = await createUserWithRefreshToken();
      await prisma.refreshToken.update({ where: { id }, data: { revokedAt: new Date() } });

      const response = await refresh(token).expect(401);

      expect(response.body.message).toBe(ErrorMessages.INVALID_REFRESH_TOKEN);
      expect(clearsRefreshCookie(response)).toBe(true);
    });

    it('and clears the cookie for an expired token', async () => {
      const { id, token } = await createUserWithRefreshToken();
      await prisma.refreshToken.update({
        where: { id },
        data: { expiresAt: new Date(Date.now() - TEST_EXPIRED_AGO_MS) },
      });

      const response = await refresh(token).expect(401);

      expect(response.body.message).toBe(ErrorMessages.INVALID_REFRESH_TOKEN);
      expect(clearsRefreshCookie(response)).toBe(true);
    });
  });
});
