import { randomUUID } from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import { StatusCodes } from 'http-status-codes';
import * as oidc from 'openid-client';
import type { z } from 'zod';
import { oauthProviderConfigs } from '../../config/oauthProviders';
import { ApiSuccessMessages } from '../../constants/apiSuccessMessages.constants';
import {
  REFRESH_TOKEN_COOKIE_NAME,
  REFRESH_TOKEN_COOKIE_OPTIONS,
} from '../../constants/auth.constants';
import {
  OAUTH_STATE_COOKIE_NAME,
  OAUTH_STATE_COOKIE_OPTIONS,
  OAuthCallbackError,
  OIDC_SCOPES,
  PKCE_CODE_CHALLENGE_METHOD,
} from '../../constants/oauth.constants';
import { redirectToFrontendCallback } from '../../lib/oauthRedirect';
import { getOidcConfiguration } from '../../lib/oidcProviders';
import type { AuthProviderSummary, OAuthStateCookie } from '../../types/oauth.types';
import {
  idTokenClaimsSchema,
  oauthProviderParamsSchema,
  oauthStateCookieSchema,
} from './auth.schema';
import { issueRefreshToken } from './auth.service';
import { resolveOAuthSignIn } from './oauth.service';

/**
 * @description Lists the sign-in providers that are switched on, so the login page shows only
 * buttons that work.
 */
export const getProviders: RequestHandler = (_req, res) => {
  const providers: AuthProviderSummary[] = Object.values(oauthProviderConfigs).map((config) => ({
    id: config.id,
    name: config.displayName,
  }));

  res
    .status(StatusCodes.OK)
    .json({ data: { providers }, message: ApiSuccessMessages.AUTH_PROVIDERS_FETCHED });
};

/**
 * @description Starts the provider's sign-in: generates state, nonce and a PKCE verifier, seals
 * them in the signed state cookie, and redirects the browser to the provider's sign-in page.
 * Failures redirect to the SPA rather than throw, because the user is looking at this tab.
 */
export const startOAuth: RequestHandler = async (req, res) => {
  const { provider } = oauthProviderParamsSchema.parse(req.params);

  // A known provider whose credentials aren't set is switched off
  const providerConfig = oauthProviderConfigs[provider];
  if (!providerConfig) {
    redirectToFrontendCallback(res, OAuthCallbackError.PROVIDER_UNAVAILABLE);
    return;
  }

  let oidcConfig: oidc.Configuration;
  try {
    oidcConfig = await getOidcConfiguration(provider);
  } catch (error) {
    req.log.error(error, `OIDC discovery failed for ${provider}`);
    redirectToFrontendCallback(res, OAuthCallbackError.PROVIDER_UNAVAILABLE);
    return;
  }

  // One-time values; only the challenge (the verifier's hash) leaves the server
  const state = oidc.randomState();
  const nonce = oidc.randomNonce();
  const codeVerifier = oidc.randomPKCECodeVerifier();
  const codeChallenge = await oidc.calculatePKCECodeChallenge(codeVerifier);

  // The callback compares what comes back against this
  const stateCookie: OAuthStateCookie = { provider, state, nonce, codeVerifier };
  res.cookie(OAUTH_STATE_COOKIE_NAME, JSON.stringify(stateCookie), OAUTH_STATE_COOKIE_OPTIONS);

  const authorizationUrl = oidc.buildAuthorizationUrl(oidcConfig, {
    redirect_uri: providerConfig.redirectUri,
    scope: OIDC_SCOPES,
    state,
    nonce,
    code_challenge: codeChallenge,
    code_challenge_method: PKCE_CODE_CHALLENGE_METHOD,
  });
  res.redirect(authorizationUrl.href);
};

/**
 * @description Reads the state cookie set by startOAuth. Returns null if it's missing, expired,
 * tampered with (cookie-parser gives `false` for a broken signature) or not the shape we wrote.
 */
const readStateCookie = (req: Request): OAuthStateCookie | null => {
  const rawCookie: unknown = req.signedCookies[OAUTH_STATE_COOKIE_NAME];
  if (typeof rawCookie !== 'string') {
    return null;
  }
  try {
    const parsed = oauthStateCookieSchema.safeParse(JSON.parse(rawCookie));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

/**
 * @description Finishes the provider's sign-in: checks the reply against the state cookie, swaps
 * the code for tokens, applies the linking rules, and on success sets the refresh cookie. Every
 * outcome redirects to the SPA's callback page, with ?error= when sign-in didn't happen.
 */
export const handleOAuthCallback: RequestHandler = async (req, res) => {
  const { provider } = oauthProviderParamsSchema.parse(req.params);

  // Single use: cleared whatever happens next, so the same reply can't be replayed
  const stateCookie = readStateCookie(req);
  res.clearCookie(OAUTH_STATE_COOKIE_NAME, OAUTH_STATE_COOKIE_OPTIONS);

  const providerConfig = oauthProviderConfigs[provider];
  if (!providerConfig) {
    redirectToFrontendCallback(res, OAuthCallbackError.PROVIDER_UNAVAILABLE);
    return;
  }

  // A sign-in started for one provider can't finish as another
  if (stateCookie?.provider !== provider) {
    req.log.warn({ provider }, 'OAuth callback without a valid state cookie');
    redirectToFrontendCallback(res, OAuthCallbackError.SIGN_IN_FAILED);
    return;
  }

  let oidcConfig: oidc.Configuration;
  try {
    oidcConfig = await getOidcConfiguration(provider);
  } catch (error) {
    req.log.error(error, `OIDC discovery failed for ${provider}`);
    redirectToFrontendCallback(res, OAuthCallbackError.PROVIDER_UNAVAILABLE);
    return;
  }

  // The registered redirect URI as the base, so the origin matches it even behind a proxy
  const callbackUrl = new URL(req.originalUrl, providerConfig.redirectUri);

  // Checks state, swaps the code using the PKCE verifier, and validates the ID token
  // (signature, issuer, audience, expiry, nonce). A user who cancels at the provider also lands here.
  let claims: z.infer<typeof idTokenClaimsSchema>;
  try {
    const tokens = await oidc.authorizationCodeGrant(oidcConfig, callbackUrl, {
      expectedState: stateCookie.state,
      expectedNonce: stateCookie.nonce,
      pkceCodeVerifier: stateCookie.codeVerifier,
      idTokenExpected: true,
    });
    claims = idTokenClaimsSchema.parse(tokens.claims());
  } catch (error) {
    req.log.warn(error, `OAuth code exchange failed for ${provider}`);
    redirectToFrontendCallback(res, OAuthCallbackError.SIGN_IN_FAILED);
    return;
  }

  const result = await resolveOAuthSignIn({
    identityProvider: providerConfig.identityProvider,
    providerUserId: claims.sub,
    email: claims.email,
    emailVerified: claims.email_verified ?? false,
  });

  if (result.error) {
    req.log.info({ provider, reason: result.error }, 'OAuth sign-in rejected');
    redirectToFrontendCallback(res, result.error);
    return;
  }

  // Same session start as password login: a new token family for this browser
  const { token } = await issueRefreshToken({
    userId: result.userId,
    familyId: randomUUID(),
    userAgent: req.header('User-Agent'),
  });
  res.cookie(REFRESH_TOKEN_COOKIE_NAME, token, REFRESH_TOKEN_COOKIE_OPTIONS);

  redirectToFrontendCallback(res);
};
