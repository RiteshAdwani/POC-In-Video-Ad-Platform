import * as oidc from 'openid-client';
import { env } from '../config/env';
import { oauthProviderConfigs } from '../config/oauthProviders';
import type { OAuthProviderId } from '../constants/oauth.constants';

// Promises, not results, so sign-ins arriving together share one discovery request.
const configurationCache = new Map<OAuthProviderId, Promise<oidc.Configuration>>();

/**
 * @description Returns the openid-client Configuration for a provider: its endpoints and signing
 * keys (found by discovery) plus our client credentials. Discovery runs once per provider; a
 * failed one is forgotten, so the next sign-in tries again instead of failing until a restart.
 */
export const getOidcConfiguration = async (
  provider: OAuthProviderId,
): Promise<oidc.Configuration> => {
  const cached = configurationCache.get(provider);
  if (cached) {
    return cached;
  }

  const providerConfig = oauthProviderConfigs[provider];
  if (!providerConfig) {
    throw new Error(`OAuth provider "${provider}" is not enabled`);
  }

  const discovery = oidc.discovery(
    new URL(providerConfig.issuerUrl),
    providerConfig.clientId,
    providerConfig.clientSecret,
    undefined,
    // The tests' fake provider runs on plain http, which openid-client refuses by default
    env.NODE_ENV === 'test' ? { execute: [oidc.allowInsecureRequests] } : undefined,
  );
  configurationCache.set(provider, discovery);

  try {
    return await discovery;
  } catch (error) {
    configurationCache.delete(provider);
    throw error;
  }
};
