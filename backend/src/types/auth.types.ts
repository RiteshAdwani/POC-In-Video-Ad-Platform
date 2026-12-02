import type { RefreshToken } from '../generated/prisma/client.js';

export interface AccessTokenPayload {
  userId: string;
}

export interface IssueRefreshTokenInput {
  userId: string;
  // A new id at login; the old token's id when rotating, so the chain stays one family.
  familyId: string;
  userAgent?: string;
}

export interface IssuedRefreshToken {
  // The row's id, which the rotated token's replacedById points at.
  id: string;
  // The raw token for the cookie - never stored.
  token: string;
}

// The fields rotation needs from the token being replaced.
export type RotatableRefreshToken = Pick<RefreshToken, 'id' | 'userId' | 'familyId'>;
