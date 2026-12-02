import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Routes } from '../../../../constants/routes.constants';
import { AuthStatus } from '../../../../constants/auth.constants';
import { PageSpinner } from '../../../../components/PageSpinner/PageSpinner';
import { useAuth } from '../../hooks/useAuth';

/**
 * @description Guards a private route - sends a signed-out user to the login page, remembering
 * where they were headed so SignInForm can send them back after a successful login.
 */
export const RequireAuth = ({ children }: { children: ReactNode }) => {
  const { status } = useAuth();
  const location = useLocation();

  if (status === AuthStatus.LOADING) {
    return <PageSpinner />;
  }

  if (status === AuthStatus.UNAUTHENTICATED) {
    return <Navigate to={Routes.LOGIN} replace state={{ from: location }} />;
  }

  return children;
};
