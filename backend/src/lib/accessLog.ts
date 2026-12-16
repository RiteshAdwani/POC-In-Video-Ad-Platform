import type { Logger, SerializedRequest } from 'pino';
import { pinoHttp } from 'pino-http';
import {
  LOG_REDACT_CENSOR,
  LOG_REDACT_QUERY_PARAM_PATTERN,
  LOG_REDACT_QUERY_PARAMS,
} from '../constants/logger.constants';
import { getRequestId } from './requestContext';

/**
 * @description Replaces the value of every sensitive query parameter in a URL, leaving the rest
 * of it as it was.
 */
export const redactSensitiveQueryParams = (url: string): string =>
  url.replace(LOG_REDACT_QUERY_PARAM_PATTERN, `$1${LOG_REDACT_CENSOR}`);

// The url and the parsed query both carry the parameters; the query is copied, never mutated.
const redactRequestSerializer = (req: SerializedRequest): SerializedRequest => {
  req.url = redactSensitiveQueryParams(req.url);
  if (req.query) {
    req.query = Object.fromEntries(
      Object.entries(req.query).map(([key, value]) => [
        key,
        LOG_REDACT_QUERY_PARAMS.includes(key) ? LOG_REDACT_CENSOR : value,
      ]),
    );
  }
  return req;
};

/**
 * @description The access-log middleware: one line per request and response. Its req.id is the
 * same request id as everywhere else, and sensitive query parameters are hidden.
 */
export const createAccessLogger = (baseLogger: Logger) =>
  pinoHttp({
    logger: baseLogger,
    genReqId: (req) => getRequestId() ?? req.id,
    serializers: { req: redactRequestSerializer },
  });
