import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { prisma } from '../../src/lib/prisma';
import {
  deleteExpiredRefreshTokens,
  issueRefreshToken,
  rotateRefreshToken,
} from '../../src/modules/auth/auth.service';
import { resetDatabaseBeforeEachTest } from '../setup/resetDatabaseBeforeEachTest';
import { createUser } from '../helpers/factories';
import { refreshCookieHeader } from '../helpers/refreshCookie';
import {
  TestApiPaths,
  TEST_CLEANUP_RUN_AT,
  TEST_EXPIRED_LONG_AGO_MS,
  TEST_EXPIRED_RECENTLY_MS,
  TEST_EXPIRES_SOON_MS,
  TEST_REFRESH_TOKEN_RETENTION_MS,
} from '../helpers/test.constants';

/**
 * @description Issues a refresh token for a new login and moves its expiry to `expiresAt`.
 */
const createRefreshTokenExpiringAt = async (expiresAt: Date) => {
  const user = await createUser();
  const issued = await issueRefreshToken({ userId: user.id, familyId: randomUUID() });
  await prisma.refreshToken.update({ where: { id: issued.id }, data: { expiresAt } });
  return issued;
};

const refreshTokenExists = async (id: string) =>
  (await prisma.refreshToken.findUnique({ where: { id } })) !== null;

const msAgo = (ms: number) => new Date(Date.now() - ms);
const msFromNow = (ms: number) => new Date(Date.now() + ms);

describe('deleteExpiredRefreshTokens', () => {
  resetDatabaseBeforeEachTest();

  it('deletes tokens that expired longer ago than the retention period', async () => {
    const longExpired = await createRefreshTokenExpiringAt(msAgo(TEST_EXPIRED_LONG_AGO_MS));

    const deletedCount = await deleteExpiredRefreshTokens();

    expect(deletedCount).toBe(1);
    expect(await refreshTokenExists(longExpired.id)).toBe(false);
  });

  it('keeps tokens that expired within the retention period', async () => {
    const recentlyExpired = await createRefreshTokenExpiringAt(msAgo(TEST_EXPIRED_RECENTLY_MS));

    const deletedCount = await deleteExpiredRefreshTokens();

    expect(deletedCount).toBe(0);
    expect(await refreshTokenExists(recentlyExpired.id)).toBe(true);
  });

  it('keeps tokens that have not expired, revoked or not', async () => {
    const current = await createRefreshTokenExpiringAt(msFromNow(TEST_EXPIRES_SOON_MS));
    const revoked = await createRefreshTokenExpiringAt(msFromNow(TEST_EXPIRES_SOON_MS));
    await prisma.refreshToken.update({
      where: { id: revoked.id },
      data: { revokedAt: new Date() },
    });

    await deleteExpiredRefreshTokens();

    expect(await refreshTokenExists(current.id)).toBe(true);
    expect(await refreshTokenExists(revoked.id)).toBe(true);
  });

  it('keeps a token that expired exactly at the cutoff and deletes one a millisecond older', async () => {
    const cutoff = TEST_CLEANUP_RUN_AT.getTime() - TEST_REFRESH_TOKEN_RETENTION_MS;
    const atCutoff = await createRefreshTokenExpiringAt(new Date(cutoff));
    const justPastCutoff = await createRefreshTokenExpiringAt(new Date(cutoff - 1));

    const deletedCount = await deleteExpiredRefreshTokens(TEST_CLEANUP_RUN_AT);

    expect(deletedCount).toBe(1);
    expect(await refreshTokenExists(atCutoff.id)).toBe(true);
    expect(await refreshTokenExists(justPastCutoff.id)).toBe(false);
  });

  it('deletes only the long-expired tokens from a mixed table', async () => {
    const longExpired = await createRefreshTokenExpiringAt(msAgo(TEST_EXPIRED_LONG_AGO_MS));
    const recentlyExpired = await createRefreshTokenExpiringAt(msAgo(TEST_EXPIRED_RECENTLY_MS));
    const current = await createRefreshTokenExpiringAt(msFromNow(TEST_EXPIRES_SOON_MS));

    const deletedCount = await deleteExpiredRefreshTokens();

    expect(deletedCount).toBe(1);
    expect(await refreshTokenExists(longExpired.id)).toBe(false);
    expect(await refreshTokenExists(recentlyExpired.id)).toBe(true);
    expect(await refreshTokenExists(current.id)).toBe(true);
  });

  it("deletes a login's old rotated token while its current token keeps working", async () => {
    const user = await createUser();
    const familyId = randomUUID();
    const first = await issueRefreshToken({ userId: user.id, familyId });
    const rotated = await rotateRefreshToken({ id: first.id, userId: user.id, familyId });
    // The first token rotated long ago and has since expired past retention
    await prisma.refreshToken.update({
      where: { id: first.id },
      data: { expiresAt: msAgo(TEST_EXPIRED_LONG_AGO_MS) },
    });

    await deleteExpiredRefreshTokens();

    expect(await refreshTokenExists(first.id)).toBe(false);
    const response = await request(app)
      .post(TestApiPaths.refresh())
      .set('Cookie', refreshCookieHeader(rotated!.token));
    expect(response.status).toBe(200);
  });

  it('gives a deleted token the same 401 an expired one got', async () => {
    const longExpired = await createRefreshTokenExpiringAt(msAgo(TEST_EXPIRED_LONG_AGO_MS));
    const refresh = () =>
      request(app)
        .post(TestApiPaths.refresh())
        .set('Cookie', refreshCookieHeader(longExpired.token));

    const beforeCleanup = await refresh();
    await deleteExpiredRefreshTokens();
    const afterCleanup = await refresh();

    expect(beforeCleanup.status).toBe(401);
    expect(afterCleanup.status).toBe(401);
  });
});
