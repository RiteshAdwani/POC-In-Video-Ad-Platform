import { z } from 'zod';
import { OAuthProviderId } from '../../constants/oauth.constants';

export const loginSchema = z.object({
  email: z.email(),
  password: z.string().min(1),
});

export const oauthProviderParamsSchema = z.object({
  provider: z.enum(OAuthProviderId),
});

// What the signed state cookie must hold; anything else means it wasn't ours.
export const oauthStateCookieSchema = z.object({
  provider: z.enum(OAuthProviderId),
  state: z.string().min(1),
  nonce: z.string().min(1),
  codeVerifier: z.string().min(1),
});

// The ID token claims sign-in relies on. openid-client has already checked the signature.
export const idTokenClaimsSchema = z.object({
  sub: z.string().min(1),
  email: z.string().optional(),
  email_verified: z.boolean().optional(),
});
