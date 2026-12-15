import { Router } from 'express';
import { loginRateLimiter } from '../../middleware/rateLimit';
import { requireAllowedOrigin } from '../../middleware/requireAllowedOrigin';
import { requireAuth } from '../../middleware/requireAuth';
import { login, logout, logoutAll, refresh } from './auth.controller';
import { getProviders, handleOAuthCallback, startOAuth } from './oauth.controller';

export const authRouter = Router();

authRouter.use(requireAllowedOrigin);

authRouter.post('/login', loginRateLimiter, login);
authRouter.post('/refresh', refresh);
authRouter.post('/logout', logout);
authRouter.post('/logout-all', requireAuth, logoutAll);

authRouter.get('/providers', getProviders);
authRouter.get('/oauth/:provider/start', startOAuth);
authRouter.get('/oauth/:provider/callback', handleOAuthCallback);
