import type { Response } from 'express';
import { env } from '../config/env';
import {
  FRONTEND_OAUTH_CALLBACK_PATH,
  OAUTH_ERROR_QUERY_PARAM,
  type OAuthCallbackError,
} from '../constants/oauth.constants';

/**
 * @description Ends an OAuth callback by sending the browser back to the SPA. With no error, the
 * refresh cookie is already set and the SPA's refresh-on-load signs the user in.
 */
export const redirectToFrontendCallback = (res: Response, error?: OAuthCallbackError): void => {
  const url = new URL(FRONTEND_OAUTH_CALLBACK_PATH, env.FRONTEND_URL);
  if (error) {
    url.searchParams.set(OAUTH_ERROR_QUERY_PARAM, error);
  }
  res.redirect(url.toString());
};
