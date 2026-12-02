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
