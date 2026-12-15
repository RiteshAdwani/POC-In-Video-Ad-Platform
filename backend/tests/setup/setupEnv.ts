import { VideoHostingProvider } from '../../src/constants/videoHosting.constants';
import {
  TEST_ALLOWED_ORIGIN,
  TEST_COOKIE_SECRET,
  TEST_GOOGLE_CLIENT_ID,
  TEST_GOOGLE_CLIENT_SECRET,
  TEST_GOOGLE_ISSUER_URL,
} from '../helpers/test.constants';
import { getTestDatabaseUrl } from './testDatabase';

// Runs in every test worker before the test file loads any app module - env.ts's own dotenv call
// never overrides a variable that's already set, so these win over the root .env.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = getTestDatabaseUrl();
process.env.VIDEO_HOSTING_PROVIDER = VideoHostingProvider.FAKE;
process.env.CORS_ORIGIN = TEST_ALLOWED_ORIGIN;
process.env.COOKIE_SECRET = TEST_COOKIE_SECRET;
process.env.FRONTEND_URL = TEST_ALLOWED_ORIGIN;
// Google is on in every file, but only files that hit /oauth/* ever contact the fake server.
process.env.GOOGLE_CLIENT_ID = TEST_GOOGLE_CLIENT_ID;
process.env.GOOGLE_CLIENT_SECRET = TEST_GOOGLE_CLIENT_SECRET;
process.env.GOOGLE_ISSUER_URL = TEST_GOOGLE_ISSUER_URL;
