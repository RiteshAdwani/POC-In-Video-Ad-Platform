import type { Response } from 'supertest';
import { REFRESH_TOKEN_COOKIE_NAME } from '../../src/constants/auth.constants';

/**
 * @description The full Set-Cookie line for the refresh cookie, or undefined if the response set
 * none - for asserting on its attributes.
 */
export const refreshSetCookieFrom = (response: Response): string | undefined => {
  const setCookie = response.headers['set-cookie'] as unknown as string[] | undefined;
  return setCookie?.find((line) => line.startsWith(`${REFRESH_TOKEN_COOKIE_NAME}=`));
};

/**
 * @description Just the raw token from the refresh cookie the response set, or undefined.
 */
export const refreshTokenFrom = (response: Response): string | undefined =>
  refreshSetCookieFrom(response)?.split(';')[0].split('=')[1];

/**
 * @description The Cookie header value a browser would send back with this refresh token.
 */
export const refreshCookieHeader = (token: string): string =>
  `${REFRESH_TOKEN_COOKIE_NAME}=${token}`;

/**
 * @description Whether the response told the browser to delete the refresh cookie (an empty value).
 */
export const clearsRefreshCookie = (response: Response): boolean =>
  refreshSetCookieFrom(response)?.startsWith(`${REFRESH_TOKEN_COOKIE_NAME}=;`) ?? false;
