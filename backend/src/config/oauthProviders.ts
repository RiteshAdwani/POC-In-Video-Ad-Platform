import { env } from './env';
import { ApiRoutePrefixes } from '../constants/apiRoutes.constants';
import {
  GOOGLE_DISPLAY_NAME,
  OAUTH_CALLBACK_PATH_SEGMENT,
  OAuthProviderId,
} from '../constants/oauth.constants';
import { IdentityProvider } from '../generated/prisma/enums';
import type { OAuthProviderConfig } from '../types/oauth.types';

const buildRedirectUri = (provider: OAuthProviderId): string =>
  new URL(
    `${ApiRoutePrefixes.AUTH}/oauth/${provider}/${OAUTH_CALLBACK_PATH_SEGMENT}`,
    env.OAUTH_REDIRECT_BASE_URL,
  ).toString();

/**
 * @description Every provider whose credentials are set. A provider missing here is switched off:
 * no login button, and its /start and /callback refuse the request.
 */
export const oauthProviderConfigs: Partial<Record<OAuthProviderId, OAuthProviderConfig>> = {
  ...(env.GOOGLE_CLIENT_ID &&
    env.GOOGLE_CLIENT_SECRET && {
      [OAuthProviderId.GOOGLE]: {
        id: OAuthProviderId.GOOGLE,
        displayName: GOOGLE_DISPLAY_NAME,
        identityProvider: IdentityProvider.GOOGLE,
        issuerUrl: env.GOOGLE_ISSUER_URL,
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        redirectUri: buildRedirectUri(OAuthProviderId.GOOGLE),
      },
    }),
};
