import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { Button, Result } from 'antd';
import { Routes } from '../../constants/routes.constants';
import {
  AuthStatus,
  OAUTH_CALLBACK_ERROR_MESSAGES,
  OAUTH_ERROR_QUERY_PARAM,
  OAuthCallbackError,
} from '../../constants/auth.constants';
import { PageSpinner } from '../../components/PageSpinner/PageSpinner';
import { useAuth } from '../../features/auth/hooks/useAuth';
import './AuthCallbackPage.css';

/**
 * @description Where the API sends the browser after a provider sign-in. On success the refresh
 * cookie is already set, so AuthProvider's refresh-on-load signs the user in; on failure the API
 * passes the reason as ?error=.
 */
export const AuthCallbackPage = () => {
  const [searchParams] = useSearchParams();
  const { status } = useAuth();
  const error = searchParams.get(OAUTH_ERROR_QUERY_PARAM) as OAuthCallbackError | null;

  if (!error && status === AuthStatus.LOADING) {
    return <PageSpinner />;
  }

  if (!error && status === AuthStatus.AUTHENTICATED) {
    return <Navigate to={Routes.VIDEOS} replace />;
  }

  const message =
    (error && OAUTH_CALLBACK_ERROR_MESSAGES[error]) ??
    OAUTH_CALLBACK_ERROR_MESSAGES[OAuthCallbackError.SIGN_IN_FAILED];

  return (
    <div className="auth-callback-page">
      <Result
        status="warning"
        title="We couldn't sign you in"
        subTitle={message}
        extra={
          <Link to={Routes.LOGIN} replace>
            <Button type="primary">Back to sign in</Button>
          </Link>
        }
      />
    </div>
  );
};
