import pino, { type LoggerOptions } from 'pino';
import { env } from '../config/env';
import {
  LOG_LEVEL_BY_ENV,
  LOG_REDACT_CENSOR,
  LOG_REDACT_PATHS,
} from '../constants/logger.constants';
import { getRequestContext } from './requestContext';

/**
 * @description The shared logger's settings, exported so tests can build an identical logger that
 * writes somewhere they can read.
 */
export const loggerOptions: LoggerOptions = {
  level: LOG_LEVEL_BY_ENV[env.NODE_ENV],
  // pino-pretty is dev-only tooling (not installed in the production image) - plain JSON lines
  // in production are what log aggregators (and pino itself) actually expect.
  transport: env.NODE_ENV === 'development' ? { target: 'pino-pretty' } : undefined,
  // The access log records request and response headers - keep tokens and cookies out of it.
  redact: { paths: LOG_REDACT_PATHS, censor: LOG_REDACT_CENSOR },
  // Stamps requestId (and clientRequestId, if any) on every line logged during a request.
  mixin: () => ({ ...getRequestContext() }),
};

/**
 * @description Shared Pino logger instance - debug-level with pretty-printing in dev, info-level
 * with plain JSON in production, silent under the automated tests.
 */
export const logger = pino(loggerOptions);
