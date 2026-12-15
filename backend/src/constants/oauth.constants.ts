import type { CookieOptions } from 'express';
import { ApiRoutePrefixes } from './apiRoutes.constants';

// The provider's slug in URLs, e.g. /auth/oauth/google/start.
export const OAuthProviderId = {
  GOOGLE: 'google',
} as const;

export type OAuthProviderId = (typeof OAuthProviderId)[keyof typeof OAuthProviderId];

export const GOOGLE_DISPLAY_NAME = 'Google';
// openid = an ID token; email and profile = those claims inside it.
export const OIDC_SCOPES = 'openid email profile';
// The PKCE challenge is the verifier's SHA-256 hash, not the verifier itself.
export const PKCE_CODE_CHALLENGE_METHOD = 'S256';

export const OAUTH_CALLBACK_PATH_SEGMENT = 'callback';

// Holds state, nonce and the PKCE verifier between the start and callback requests.
export const OAUTH_STATE_COOKIE_NAME = 'oauth_state';
export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
// Lax, not Strict: the provider's redirect back is a cross-site navigation, which Strict would strip the cookie from.
export const OAUTH_STATE_COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  signed: true,
  path: `${ApiRoutePrefixes.AUTH}/oauth`,
  maxAge: OAUTH_STATE_TTL_MS,
};

// The SPA route the callback redirects to; it shows the matching message for `error`.
export const FRONTEND_OAUTH_CALLBACK_PATH = '/auth/callback';
export const OAUTH_ERROR_QUERY_PARAM = 'error';

// Sent to the SPA as ?error=..., never as a status code - the callback is a browser navigation.
export const OAuthCallbackError = {
  NOT_INVITED: 'not_invited',
  EMAIL_ALREADY_REGISTERED: 'email_already_registered',
  PROVIDER_UNAVAILABLE: 'provider_unavailable',
  SIGN_IN_FAILED: 'sign_in_failed',
} as const;

export type OAuthCallbackError = (typeof OAuthCallbackError)[keyof typeof OAuthCallbackError];
