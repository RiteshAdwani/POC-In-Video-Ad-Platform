import request, { type Response } from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { prisma } from '../../src/lib/prisma';
import { hashRefreshToken } from '../../src/lib/refreshToken';
import { OAuthCallbackError, OAUTH_STATE_COOKIE_NAME } from '../../src/constants/oauth.constants';
import { resetDatabaseBeforeEachTest } from '../setup/resetDatabaseBeforeEachTest';
import { createGoogleIdentity, createUser } from '../helpers/factories';
import { refreshSetCookieFrom, refreshTokenFrom } from '../helpers/refreshCookie';
import {
  approveAtFakeGoogle,
  callbackErrorFrom,
  finishGoogleSignIn,
  setFakeGoogleClaims,
  signInWithGoogle,
  startGoogleSignIn,
  useFakeGoogle,
} from '../helpers/fakeGoogle';
import {
  TestApiPaths,
  TEST_COOKIE_DELETED_EXPIRES,
  TEST_FAKE_GOOGLE_AUTHORIZE_URL,
  TEST_FORGED_OAUTH_STATE,
  TEST_FRONTEND_CALLBACK_URL,
  TEST_GOOGLE_CLIENT_ID,
  TEST_GOOGLE_NEW_EMAIL,
  TEST_GOOGLE_REDIRECT_URI,
  TEST_ID_TOKEN_EXPIRED_AGO_SECONDS,
  TEST_OAUTH_STATE_COOKIE_ATTRIBUTES,
  TEST_OTHER_CLIENT_ID,
  TEST_UNKNOWN_OAUTH_PROVIDER,
  TEST_UNLINKED_GOOGLE_SUB,
  TEST_WRONG_ISSUER_URL,
  TEST_WRONG_NONCE,
} from '../helpers/test.constants';

/**
 * @description A user with a linked Google account, and the claims Google sends for that account.
 */
const createLinkedGoogleUser = async () => {
  const user = await createUser();
  const identity = await createGoogleIdentity(user);
  const claims = { sub: identity.providerUserId, email: user.email, email_verified: true };
  return { user, identity, claims };
};

/**
 * @description The full Set-Cookie line for the OAuth state cookie, or undefined.
 */
const stateSetCookieFrom = (response: Response): string | undefined => {
  const setCookie = response.headers['set-cookie'] as unknown as string[] | undefined;
  return setCookie?.find((line) => line.startsWith(`${OAUTH_STATE_COOKIE_NAME}=`));
};

/**
 * @description Swaps the state in Google's redirect, as an attacker sending their own link would.
 */
const withState = (callbackPath: string, state: string): string => {
  const url = new URL(callbackPath, TEST_GOOGLE_REDIRECT_URI);
  url.searchParams.set('state', state);
  return `${url.pathname}${url.search}`;
};

/**
 * @description Asserts a rejected callback: the error is in the redirect and no session started.
 */
const expectRejected = async (response: Response, error: OAuthCallbackError) => {
  expect(callbackErrorFrom(response)).toBe(error);
  expect(refreshTokenFrom(response)).toBeUndefined();
  expect(await prisma.refreshToken.count()).toBe(0);
};

describe('GET /auth/providers', () => {
  it('lists Google when its keys are set', async () => {
    const response = await request(app).get(TestApiPaths.authProviders());

    expect(response.status).toBe(200);
    expect(response.body.data.providers).toEqual([{ id: 'google', name: 'Google' }]);
  });
});

describe('GET /auth/oauth/:provider/start', () => {
  useFakeGoogle();

  it('redirects to Google with state, nonce and a PKCE challenge', async () => {
    const { response, authorizeUrl } = await startGoogleSignIn();
    const url = new URL(authorizeUrl);

    expect(response.status).toBe(302);
    expect(`${url.origin}${url.pathname}`).toBe(TEST_FAKE_GOOGLE_AUTHORIZE_URL);
    expect(url.searchParams.get('client_id')).toBe(TEST_GOOGLE_CLIENT_ID);
    expect(url.searchParams.get('redirect_uri')).toBe(TEST_GOOGLE_REDIRECT_URI);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('scope')).toBe('openid email profile');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('state')).toBeTruthy();
    expect(url.searchParams.get('nonce')).toBeTruthy();
    expect(url.searchParams.get('code_challenge')).toBeTruthy();
  });

  it('stores state, nonce and verifier in a signed, short-lived, http-only cookie', async () => {
    const { response, authorizeUrl } = await startGoogleSignIn();
    const setCookie = stateSetCookieFrom(response);

    expect(setCookie).toBeDefined();
    for (const attribute of TEST_OAUTH_STATE_COOKIE_ATTRIBUTES) {
      expect(setCookie).toContain(attribute);
    }
    // "s:" marks a signed cookie; the PKCE verifier itself never appears in Google's URL
    expect(decodeURIComponent(setCookie!)).toContain(`${OAUTH_STATE_COOKIE_NAME}=s:`);
    expect(authorizeUrl).not.toContain('code_verifier');
  });

  it('gives each sign-in its own state and nonce', async () => {
    const first = new URL((await startGoogleSignIn()).authorizeUrl).searchParams;
    const second = new URL((await startGoogleSignIn()).authorizeUrl).searchParams;

    expect(first.get('state')).not.toBe(second.get('state'));
    expect(first.get('nonce')).not.toBe(second.get('nonce'));
  });

  it('rejects a provider that does not exist with 400', async () => {
    const response = await request(app).get(TestApiPaths.oauthStart(TEST_UNKNOWN_OAUTH_PROVIDER));

    expect(response.status).toBe(400);
  });
});

describe('GET /auth/oauth/:provider/callback', () => {
  resetDatabaseBeforeEachTest();
  useFakeGoogle();

  describe('a linked Google account', () => {
    it('signs in and sends the browser back to the app', async () => {
      const { user, claims } = await createLinkedGoogleUser();

      const response = await signInWithGoogle(claims);

      expect(response.status).toBe(302);
      expect(response.headers.location).toBe(TEST_FRONTEND_CALLBACK_URL);
      const token = refreshTokenFrom(response);
      expect(token).toBeDefined();
      const stored = await prisma.refreshToken.findUniqueOrThrow({
        where: { tokenHash: hashRefreshToken(token!) },
      });
      expect(stored.userId).toBe(user.id);
      expect(refreshSetCookieFrom(response)).toContain('HttpOnly');
    });

    it('clears the state cookie, so it works only once', async () => {
      const { claims } = await createLinkedGoogleUser();

      const response = await signInWithGoogle(claims);

      expect(stateSetCookieFrom(response)).toContain(TEST_COOKIE_DELETED_EXPIRES);
    });

    it('records the sign-in and keeps the stored email current', async () => {
      const { identity, claims } = await createLinkedGoogleUser();

      await signInWithGoogle({ ...claims, email: TEST_GOOGLE_NEW_EMAIL });

      const updated = await prisma.identity.findUniqueOrThrow({ where: { id: identity.id } });
      expect(updated.email).toBe(TEST_GOOGLE_NEW_EMAIL);
      expect(updated.emailVerified).toBe(true);
      expect(updated.lastLoginAt).not.toBeNull();
    });
  });

  describe('an account nobody linked', () => {
    it('turns away a stranger and stores nothing', async () => {
      const response = await signInWithGoogle({
        sub: TEST_UNLINKED_GOOGLE_SUB,
        email: TEST_GOOGLE_NEW_EMAIL,
        email_verified: true,
      });

      await expectRejected(response, OAuthCallbackError.NOT_INVITED);
      expect(await prisma.user.count()).toBe(0);
      expect(await prisma.identity.count()).toBe(0);
    });

    it('points a verified email that has a password account to linking, without linking it', async () => {
      const user = await createUser();

      const response = await signInWithGoogle({
        sub: TEST_UNLINKED_GOOGLE_SUB,
        email: user.email,
        email_verified: true,
      });

      await expectRejected(response, OAuthCallbackError.EMAIL_ALREADY_REGISTERED);
      expect(await prisma.identity.count()).toBe(0);
    });

    it('never matches an account on an unverified email', async () => {
      const user = await createUser();

      const response = await signInWithGoogle({
        sub: TEST_UNLINKED_GOOGLE_SUB,
        email: user.email,
        email_verified: false,
      });

      await expectRejected(response, OAuthCallbackError.NOT_INVITED);
      expect(await prisma.identity.count()).toBe(0);
    });

    it('treats a missing email_verified claim as unverified', async () => {
      const user = await createUser();

      const response = await signInWithGoogle({ sub: TEST_UNLINKED_GOOGLE_SUB, email: user.email });

      await expectRejected(response, OAuthCallbackError.NOT_INVITED);
    });
  });

  describe('a callback that fails a security check', () => {
    it('rejects a state that does not match the cookie', async () => {
      const { claims } = await createLinkedGoogleUser();
      setFakeGoogleClaims(claims);
      const { authorizeUrl, stateCookie } = await startGoogleSignIn();
      const callbackPath = await approveAtFakeGoogle(authorizeUrl);

      const response = await finishGoogleSignIn(
        withState(callbackPath, TEST_FORGED_OAUTH_STATE),
        stateCookie,
      );

      await expectRejected(response, OAuthCallbackError.SIGN_IN_FAILED);
    });

    it('rejects a callback without the state cookie', async () => {
      const { claims } = await createLinkedGoogleUser();
      setFakeGoogleClaims(claims);
      const { authorizeUrl } = await startGoogleSignIn();
      const callbackPath = await approveAtFakeGoogle(authorizeUrl);

      const response = await finishGoogleSignIn(callbackPath);

      await expectRejected(response, OAuthCallbackError.SIGN_IN_FAILED);
    });

    it('rejects a state cookie whose signature was tampered with', async () => {
      const { claims } = await createLinkedGoogleUser();
      setFakeGoogleClaims(claims);
      const { authorizeUrl, stateCookie } = await startGoogleSignIn();
      const callbackPath = await approveAtFakeGoogle(authorizeUrl);

      // Any change to a signed cookie breaks its signature
      const response = await finishGoogleSignIn(callbackPath, `${stateCookie}x`);

      await expectRejected(response, OAuthCallbackError.SIGN_IN_FAILED);
    });

    it('rejects an ID token with the wrong nonce', async () => {
      const { claims } = await createLinkedGoogleUser();

      const response = await signInWithGoogle({ ...claims, nonce: TEST_WRONG_NONCE });

      await expectRejected(response, OAuthCallbackError.SIGN_IN_FAILED);
    });

    it('rejects an expired ID token', async () => {
      const { claims } = await createLinkedGoogleUser();
      const expiredAt = Math.floor(Date.now() / 1000) - TEST_ID_TOKEN_EXPIRED_AGO_SECONDS;

      const response = await signInWithGoogle({ ...claims, iat: expiredAt - 60, exp: expiredAt });

      await expectRejected(response, OAuthCallbackError.SIGN_IN_FAILED);
    });

    it('rejects an ID token issued to another app', async () => {
      const { claims } = await createLinkedGoogleUser();

      const response = await signInWithGoogle({ ...claims, aud: TEST_OTHER_CLIENT_ID });

      await expectRejected(response, OAuthCallbackError.SIGN_IN_FAILED);
    });

    it('rejects an ID token from another issuer', async () => {
      const { claims } = await createLinkedGoogleUser();

      const response = await signInWithGoogle({ ...claims, iss: TEST_WRONG_ISSUER_URL });

      await expectRejected(response, OAuthCallbackError.SIGN_IN_FAILED);
    });
  });
});
