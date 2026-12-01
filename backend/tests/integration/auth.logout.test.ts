import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { prisma } from '../../src/lib/prisma';
import { issueRefreshToken } from '../../src/modules/auth/auth.service';
import { resetDatabaseBeforeEachTest } from '../setup/resetDatabaseBeforeEachTest';
import { authHeaderFor, createUser } from '../helpers/factories';
import {
  clearsRefreshCookie,
  refreshCookieHeader,
  refreshTokenFrom,
} from '../helpers/refreshCookie';
import { TestApiPaths, TEST_UNKNOWN_REFRESH_TOKEN } from '../helpers/test.constants';

/**
 * @description Posts to an auth route the way the browser does, with the refresh token in the
 * cookie - or with no cookie at all.
 */
const postWithRefreshCookie = (path: string, token?: string) => {
  const call = request(app).post(path);
  return token ? call.set('Cookie', refreshCookieHeader(token)) : call;
};

describe('POST /auth/logout', () => {
  resetDatabaseBeforeEachTest();

  it('revokes every token in the family, not just the current one, and clears the cookie', async () => {
    const user = await createUser();
    const familyId = randomUUID();
    const { token } = await issueRefreshToken({ userId: user.id, familyId });
    const rotated = await postWithRefreshCookie(TestApiPaths.refresh(), token).expect(200);

    const response = await postWithRefreshCookie(
      TestApiPaths.logout(),
      refreshTokenFrom(rotated),
    ).expect(200);

    expect(clearsRefreshCookie(response)).toBe(true);
    expect(await prisma.refreshToken.count({ where: { familyId, revokedAt: null } })).toBe(0);
  });

  it('makes the logged-out token useless for refreshing', async () => {
    const user = await createUser();
    const { token } = await issueRefreshToken({ userId: user.id, familyId: randomUUID() });
    await postWithRefreshCookie(TestApiPaths.logout(), token).expect(200);

    await postWithRefreshCookie(TestApiPaths.refresh(), token).expect(401);
  });

  it("leaves the user's other logins signed in", async () => {
    const user = await createUser();
    const thisLogin = await issueRefreshToken({ userId: user.id, familyId: randomUUID() });
    const otherLogin = await issueRefreshToken({ userId: user.id, familyId: randomUUID() });

    await postWithRefreshCookie(TestApiPaths.logout(), thisLogin.token).expect(200);

    await postWithRefreshCookie(TestApiPaths.refresh(), otherLogin.token).expect(200);
  });

  describe('still succeeds and clears the cookie', () => {
    it('with no cookie', async () => {
      const response = await postWithRefreshCookie(TestApiPaths.logout()).expect(200);

      expect(clearsRefreshCookie(response)).toBe(true);
    });

    it('with a token that was never issued', async () => {
      const response = await postWithRefreshCookie(
        TestApiPaths.logout(),
        TEST_UNKNOWN_REFRESH_TOKEN,
      ).expect(200);

      expect(clearsRefreshCookie(response)).toBe(true);
    });
  });
});

describe('POST /auth/logout-all', () => {
  resetDatabaseBeforeEachTest();

  it("revokes every one of the user's logins and clears this browser's cookie", async () => {
    const user = await createUser();
    await issueRefreshToken({ userId: user.id, familyId: randomUUID() });
    await issueRefreshToken({ userId: user.id, familyId: randomUUID() });

    const response = await request(app)
      .post(TestApiPaths.logoutAll())
      .set('Authorization', authHeaderFor(user))
      .expect(200);

    expect(clearsRefreshCookie(response)).toBe(true);
    expect(await prisma.refreshToken.count({ where: { userId: user.id, revokedAt: null } })).toBe(
      0,
    );
  });

  it("leaves other users' logins alone", async () => {
    const user = await createUser();
    const otherUser = await createUser();
    const otherLogin = await issueRefreshToken({ userId: otherUser.id, familyId: randomUUID() });

    await request(app)
      .post(TestApiPaths.logoutAll())
      .set('Authorization', authHeaderFor(user))
      .expect(200);

    await postWithRefreshCookie(TestApiPaths.refresh(), otherLogin.token).expect(200);
  });

  it('rejects a request without an access token', async () => {
    await request(app).post(TestApiPaths.logoutAll()).expect(401);
  });
});
