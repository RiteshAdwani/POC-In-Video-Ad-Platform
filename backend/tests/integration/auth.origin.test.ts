import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { prisma } from '../../src/lib/prisma';
import { issueRefreshToken } from '../../src/modules/auth/auth.service';
import { ErrorMessages } from '../../src/constants/errorMessages.constants';
import { resetDatabaseBeforeEachTest } from '../setup/resetDatabaseBeforeEachTest';
import { createUser } from '../helpers/factories';
import { refreshCookieHeader } from '../helpers/refreshCookie';
import {
  TestApiPaths,
  TEST_ALLOWED_ORIGIN,
  TEST_FOREIGN_ORIGIN,
  TEST_PASSWORD,
  TEST_UNKNOWN_EMAIL,
} from '../helpers/test.constants';

/**
 * @description A refresh request carrying a valid cookie, as a browser on `origin` would send it.
 */
const refreshFrom = async (origin?: string) => {
  const user = await createUser();
  const { id, token } = await issueRefreshToken({ userId: user.id, familyId: randomUUID() });
  const call = request(app).post(TestApiPaths.refresh()).set('Cookie', refreshCookieHeader(token));
  return { id, response: await (origin ? call.set('Origin', origin) : call) };
};

describe('Origin check on /auth routes', () => {
  resetDatabaseBeforeEachTest();

  it('rejects another site with 403 before the token is touched', async () => {
    const { id, response } = await refreshFrom(TEST_FOREIGN_ORIGIN);

    expect(response.status).toBe(403);
    expect(response.body.message).toBe(ErrorMessages.ORIGIN_NOT_ALLOWED);
    const row = await prisma.refreshToken.findUniqueOrThrow({ where: { id } });
    expect(row.replacedById).toBeNull();
  });

  it('allows the frontend origin', async () => {
    const { response } = await refreshFrom(TEST_ALLOWED_ORIGIN);

    expect(response.status).toBe(200);
  });

  it('allows a request with no Origin, as non-browser clients send', async () => {
    const { response } = await refreshFrom();

    expect(response.status).toBe(200);
  });

  it('guards login too', async () => {
    await request(app)
      .post(TestApiPaths.login())
      .set('Origin', TEST_FOREIGN_ORIGIN)
      .send({ email: TEST_UNKNOWN_EMAIL, password: TEST_PASSWORD })
      .expect(403);
  });
});
