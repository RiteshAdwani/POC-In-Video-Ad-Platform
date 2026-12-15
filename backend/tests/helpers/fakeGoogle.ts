import { OAuth2Server } from 'oauth2-mock-server';
import request, { type Response } from 'supertest';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { app } from '../../src/app';
import {
  OAUTH_ERROR_QUERY_PARAM,
  OAUTH_STATE_COOKIE_NAME,
} from '../../src/constants/oauth.constants';
import {
  TestApiPaths,
  TEST_FAKE_GOOGLE_HOST,
  TEST_FAKE_GOOGLE_KEY_ALGORITHM,
  TEST_FAKE_GOOGLE_PORT,
  TEST_GOOGLE_ISSUER_URL,
  TEST_GOOGLE_PROVIDER,
} from './test.constants';

// What the fake Google writes into its next ID token: sub, email, email_verified, and any standard
// claim (aud, exp, nonce, iss) a test wants to break.
export type FakeGoogleClaims = Record<string, unknown>;

const fakeGoogle = new OAuth2Server();
let nextClaims: FakeGoogleClaims = {};

/**
 * @description Runs the fake Google server for the whole test file: starts it before the first
 * test, forgets the claims after each one, and stops it at the end. Call once inside describe().
 */
export const useFakeGoogle = () => {
  beforeAll(async () => {
    await fakeGoogle.issuer.keys.generate(TEST_FAKE_GOOGLE_KEY_ALGORITHM);
    fakeGoogle.issuer.url = TEST_GOOGLE_ISSUER_URL;
    // Runs after the library sets its own claims, so a test's values win, even for aud or nonce.
    fakeGoogle.service.on('beforeTokenSigning', (token) => {
      Object.assign(token.payload, nextClaims);
    });
    await fakeGoogle.start(TEST_FAKE_GOOGLE_PORT, TEST_FAKE_GOOGLE_HOST);
  });
  afterEach(() => {
    nextClaims = {};
  });
  afterAll(() => fakeGoogle.stop());
};

/**
 * @description Sets the claims the fake Google puts in the next ID token it signs. Use it with
 * the step-by-step helpers; signInWithGoogle calls it for you.
 */
export const setFakeGoogleClaims = (claims: FakeGoogleClaims) => {
  nextClaims = claims;
};

/**
 * @description Step 1: clicks "Continue with Google". Returns the response, the Google URL it
 * redirects to, and the Cookie header that carries the state cookie back on the callback.
 */
export const startGoogleSignIn = async () => {
  const response = await request(app).get(TestApiPaths.oauthStart(TEST_GOOGLE_PROVIDER));
  const setCookie = response.headers['set-cookie'] as unknown as string[] | undefined;
  const stateCookie = setCookie
    ?.find((line) => line.startsWith(`${OAUTH_STATE_COOKIE_NAME}=`))
    ?.split(';')[0];
  return { response, authorizeUrl: response.headers.location as string, stateCookie };
};

/**
 * @description Step 2: the user approves on the fake Google page. Returns the callback path and
 * query (code and state) that Google sends the browser back to.
 */
export const approveAtFakeGoogle = async (authorizeUrl: string): Promise<string> => {
  const googleResponse = await fetch(authorizeUrl, { redirect: 'manual' });
  const callbackUrl = new URL(googleResponse.headers.get('location')!);
  return `${callbackUrl.pathname}${callbackUrl.search}`;
};

/**
 * @description Step 3: the browser lands on our callback. Leave stateCookie out to act like a
 * browser that lost the cookie.
 */
export const finishGoogleSignIn = (callbackPath: string, stateCookie?: string) => {
  const call = request(app).get(callbackPath);
  return stateCookie ? call.set('Cookie', stateCookie) : call;
};

/**
 * @description The whole happy path in one call: start, approve with these claims, land on the
 * callback with the state cookie. Returns the callback's response.
 */
export const signInWithGoogle = async (claims: FakeGoogleClaims): Promise<Response> => {
  setFakeGoogleClaims(claims);
  const { authorizeUrl, stateCookie } = await startGoogleSignIn();
  const callbackPath = await approveAtFakeGoogle(authorizeUrl);
  return finishGoogleSignIn(callbackPath, stateCookie);
};

/**
 * @description The ?error code the callback redirected the browser with, or null on success.
 */
export const callbackErrorFrom = (response: Response): string | null =>
  new URL(response.headers.location as string).searchParams.get(OAUTH_ERROR_QUERY_PARAM);
