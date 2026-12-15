import type { IdentityProvider } from '../generated/prisma/enums';
import type { OAuthCallbackError, OAuthProviderId } from '../constants/oauth.constants';

export interface OAuthProviderConfig {
  id: OAuthProviderId;
  displayName: string;
  // What the Identity row stores for this provider.
  identityProvider: IdentityProvider;
  issuerUrl: string;
  clientId: string;
  clientSecret: string;
  // Must match the URI registered with the provider exactly.
  redirectUri: string;
}

// What the signed state cookie carries from /start to /callback.
export interface OAuthStateCookie {
  provider: OAuthProviderId;
  state: string;
  nonce: string;
  codeVerifier: string;
}

export interface AuthProviderSummary {
  id: OAuthProviderId;
  name: string;
}

// Who the provider says signed in, as the linking rules need it.
export interface OAuthSignInInput {
  identityProvider: IdentityProvider;
  providerUserId: string;
  email?: string;
  emailVerified: boolean;
}

// Either the user to sign in, or why they can't be.
export type OAuthSignInResult =
  { userId: string; error?: never } | { error: OAuthCallbackError; userId?: never };
