import { ACCESS_TOKEN_STORAGE_KEY } from '../constants/auth.constants';

/**
 * @description Reads the access token, or null if this tab has none. It's kept in sessionStorage
 * so a reload reuses it instead of asking /auth/refresh for a new one.
 */
export const getAccessToken = (): string | null => sessionStorage.getItem(ACCESS_TOKEN_STORAGE_KEY);

/**
 * @description Stores a new access token after login or refresh, or null to clear it on logout.
 */
export const setAccessToken = (token: string | null): void => {
  if (token) {
    sessionStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, token);
  } else {
    sessionStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
  }
};
