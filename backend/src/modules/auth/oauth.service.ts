import { prisma } from '../../lib/prisma';
import { OAuthCallbackError } from '../../constants/oauth.constants';
import type { OAuthSignInInput, OAuthSignInResult } from '../../types/oauth.types';

/**
 * @description Applies the account-linking rules to a provider sign-in. Only an identity that is
 * already linked signs in; nothing is ever created here, because only invites create users. An
 * unverified email is never used to match an account.
 */
export const resolveOAuthSignIn = async ({
  identityProvider,
  providerUserId,
  email,
  emailVerified,
}: OAuthSignInInput): Promise<OAuthSignInResult> => {
  // Keyed by the provider's permanent id, never by email - emails can change hands
  const identity = await prisma.identity.findUnique({
    where: { provider_providerUserId: { provider: identityProvider, providerUserId } },
    select: { id: true, userId: true },
  });

  if (identity) {
    // Keep the stored email current, so a change at the provider shows up here
    await prisma.identity.update({
      where: { id: identity.id },
      data: { email, emailVerified, lastLoginAt: new Date() },
    });
    return { userId: identity.userId };
  }

  // Linking must happen from a signed-in session, so a matching email only gets a hint
  if (email && emailVerified) {
    const existingUser = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existingUser) {
      return { error: OAuthCallbackError.EMAIL_ALREADY_REGISTERED };
    }
  }

  return { error: OAuthCallbackError.NOT_INVITED };
};
