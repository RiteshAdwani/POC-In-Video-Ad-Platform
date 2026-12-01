import { createContext } from 'react';
import type { AuthStatus } from '../../../constants/auth.constants';

export type AuthContextValue = {
  // LOADING while a new tab's first /auth/refresh is pending, so route guards don't redirect early.
  status: AuthStatus;
  login: (token: string) => void;
  logout: () => void;
};

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);
