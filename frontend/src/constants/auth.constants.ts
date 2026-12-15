import { ApiRoutes } from './apiRoutes.constants';

export const AuthStatus = {
  LOADING: 'loading',
  AUTHENTICATED: 'authenticated',
  UNAUTHENTICATED: 'unauthenticated',
} as const;

export type AuthStatus = (typeof AuthStatus)[keyof typeof AuthStatus];

// Sends and accepts the refresh cookie, which a cross-origin request otherwise drops.
export const WITH_REFRESH_COOKIE = { withCredentials: true } as const;

// A 401 from these means wrong credentials or no session, not an expired access token.
export const ROUTES_WITHOUT_REFRESH_RETRY: readonly string[] = [
  ApiRoutes.login(),
  ApiRoutes.refresh(),
  ApiRoutes.logout(),
];

// sessionStorage key - survives a reload, cleared when the tab closes.
export const ACCESS_TOKEN_STORAGE_KEY = 'accessToken';

// The query param the API's OAuth callback puts the failure reason in.
export const OAUTH_ERROR_QUERY_PARAM = 'error';

// Matches the backend's OAuthCallbackError values.
export const OAuthCallbackError = {
  NOT_INVITED: 'not_invited',
  EMAIL_ALREADY_REGISTERED: 'email_already_registered',
  PROVIDER_UNAVAILABLE: 'provider_unavailable',
  SIGN_IN_FAILED: 'sign_in_failed',
} as const;

export type OAuthCallbackError = (typeof OAuthCallbackError)[keyof typeof OAuthCallbackError];

export const OAUTH_CALLBACK_ERROR_MESSAGES: Record<OAuthCallbackError, string> = {
  [OAuthCallbackError.NOT_INVITED]: "This account hasn't been invited.",
  [OAuthCallbackError.EMAIL_ALREADY_REGISTERED]:
    'An account with this email exists. Sign in with your existing method to link it.',
  [OAuthCallbackError.PROVIDER_UNAVAILABLE]:
    'This sign-in method is unavailable right now. Try another way to sign in.',
  [OAuthCallbackError.SIGN_IN_FAILED]: "Sign-in didn't complete. Please try again.",
};
