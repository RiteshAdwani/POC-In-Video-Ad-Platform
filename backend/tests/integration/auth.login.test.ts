import request from 'supertest';
import bcrypt from 'bcryptjs';
import { describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { verifyAuthToken } from '../../src/lib/jwt';
import { prisma } from '../../src/lib/prisma';
import { hashRefreshToken } from '../../src/lib/refreshToken';
import { ErrorMessages } from '../../src/constants/errorMessages.constants';
import { resetDatabaseBeforeEachTest } from '../setup/resetDatabaseBeforeEachTest';
import { createUser } from '../helpers/factories';
import { refreshSetCookieFrom, refreshTokenFrom } from '../helpers/refreshCookie';
import {
  TestApiPaths,
  TEST_BCRYPT_ROUNDS,
  TEST_PASSWORD,
  TEST_REFRESH_COOKIE_ATTRIBUTES,
  TEST_UNKNOWN_EMAIL,
  TEST_USER_AGENT,
  TEST_WRONG_PASSWORD,
} from '../helpers/test.constants';

/**
 * @description A user who can log in with TEST_PASSWORD.
 */
const createUserWithPassword = async () =>
  createUser({ passwordHash: await bcrypt.hash(TEST_PASSWORD, TEST_BCRYPT_ROUNDS) });

/**
 * @description Posts a login attempt.
 */
const login = (email: string, password: string) =>
  request(app)
    .post(TestApiPaths.login())
    .set('User-Agent', TEST_USER_AGENT)
    .send({ email, password });

describe('POST /auth/login', () => {
  resetDatabaseBeforeEachTest();

  it('issues an access token for the right email and password', async () => {
    const user = await createUserWithPassword();

    const response = await login(user.email, TEST_PASSWORD).expect(200);

    expect(verifyAuthToken(response.body.data.accessToken).userId).toBe(user.id);
  });

  describe('refresh cookie', () => {
    it('stores only the hash of the token it sets in the cookie, in a new family', async () => {
      const user = await createUserWithPassword();

      const response = await login(user.email, TEST_PASSWORD).expect(200);

      const token = refreshTokenFrom(response);
      expect(token).toBeDefined();
      const rows = await prisma.refreshToken.findMany({ where: { userId: user.id } });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        tokenHash: hashRefreshToken(token!),
        userAgent: TEST_USER_AGENT,
        revokedAt: null,
        replacedById: null,
      });
      expect(rows[0].tokenHash).not.toBe(token);
    });

    it('sets the cookie HttpOnly, Secure, SameSite=Lax and scoped to the auth routes', async () => {
      const user = await createUserWithPassword();

      const response = await login(user.email, TEST_PASSWORD).expect(200);

      const setCookie = refreshSetCookieFrom(response);
      for (const attribute of TEST_REFRESH_COOKIE_ATTRIBUTES) {
        expect(setCookie).toContain(attribute);
      }
    });

    it('starts a separate family for each login', async () => {
      const user = await createUserWithPassword();

      await login(user.email, TEST_PASSWORD).expect(200);
      await login(user.email, TEST_PASSWORD).expect(200);

      const rows = await prisma.refreshToken.findMany({ where: { userId: user.id } });
      expect(new Set(rows.map((row) => row.familyId)).size).toBe(2);
    });

    it('sets no cookie and stores no token when the login fails', async () => {
      const user = await createUserWithPassword();

      const response = await login(user.email, TEST_WRONG_PASSWORD).expect(401);

      expect(refreshSetCookieFrom(response)).toBeUndefined();
      expect(await prisma.refreshToken.count()).toBe(0);
    });
  });

  // Every failure gets the same 401 and message, so a caller can't tell which part was wrong.
  describe('rejects with the same 401', () => {
    it('for a wrong password', async () => {
      const user = await createUserWithPassword();

      const response = await login(user.email, TEST_WRONG_PASSWORD).expect(401);

      expect(response.body.message).toBe(ErrorMessages.INVALID_CREDENTIALS);
    });

    it('for an email no user has', async () => {
      const response = await login(TEST_UNKNOWN_EMAIL, TEST_PASSWORD).expect(401);

      expect(response.body.message).toBe(ErrorMessages.INVALID_CREDENTIALS);
    });

    it('for a user who has no password, such as one who joined with Google', async () => {
      const user = await createUser({ passwordHash: null });

      const response = await login(user.email, TEST_PASSWORD).expect(401);

      expect(response.body.message).toBe(ErrorMessages.INVALID_CREDENTIALS);
    });
  });
});
