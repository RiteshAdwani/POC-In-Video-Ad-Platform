import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { Routes } from '../../../../constants/routes.constants';
import { AuthStatus } from '../../../../constants/auth.constants';
import { PageSpinner } from '../../../../components/PageSpinner/PageSpinner';
import { useAuth } from '../../hooks/useAuth';

/**
 * @description Guards the login page - an already-signed-in user skips straight past it instead
 * of being shown the form again.
 */
export const RequireGuest = ({ children }: { children: ReactNode }) => {
  const { status } = useAuth();

  if (status === AuthStatus.LOADING) {
    return <PageSpinner />;
  }

  if (status === AuthStatus.AUTHENTICATED) {
    return <Navigate to={Routes.VIDEOS} replace />;
  }

  return children;
};
