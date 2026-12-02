import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { refreshAccessToken } from '../../../api/axiosInstance';
import { AuthStatus } from '../../../constants/auth.constants';
import { getAccessToken, setAccessToken } from '../../../lib/authToken';
import { setUnauthorizedListener } from '../../../lib/authEvents';
import { AuthContext } from './authContext';

/**
 * @description Tracks whether a user is signed in. A tab that already holds an access token starts
 * signed in; a new tab restores the session by trading the refresh cookie for a token.
 */
export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<AuthStatus>(() =>
    getAccessToken() ? AuthStatus.AUTHENTICATED : AuthStatus.LOADING,
  );

  const login = useCallback((token: string) => {
    setAccessToken(token);
    setStatus(AuthStatus.AUTHENTICATED);
  }, []);

  // Local only - the API call (if any) is the caller's job. Clears cached data so the next user
  // never sees the last one's.
  const logout = useCallback(() => {
    setAccessToken(null);
    setStatus(AuthStatus.UNAUTHENTICATED);
    queryClient.clear();
  }, [queryClient]);

  // An expired stored token is fine - its first 401 refreshes it through the interceptor.
  useEffect(() => {
    if (getAccessToken()) {
      return;
    }
    refreshAccessToken()
      .then(() => setStatus(AuthStatus.AUTHENTICATED))
      .catch(() => setStatus(AuthStatus.UNAUTHENTICATED));
  }, []);

  /**
   * @description Lets axiosInstance's response interceptor force a logout once a refresh fails -
   * it lives outside the React tree, so this is how it reaches this state.
   */
  useEffect(() => {
    setUnauthorizedListener(logout);
    return () => setUnauthorizedListener(null);
  }, [logout]);

  const value = useMemo(() => ({ status, login, logout }), [status, login, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
