// Fields the access log must never write out - credentials a log reader could reuse.
export const LOG_REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
];
export const LOG_REDACT_CENSOR = '[REDACTED]';

// Query parameters hidden from logged URLs - an OAuth callback's code can be exchanged for tokens.
export const LOG_REDACT_QUERY_PARAMS = ['code'];
// Matches "?code=..." or "&code=..." up to the next parameter; group 1 keeps the "?code=" part.
export const LOG_REDACT_QUERY_PARAM_PATTERN = new RegExp(
  `([?&](?:${LOG_REDACT_QUERY_PARAMS.join('|')})=)[^&#]*`,
  'g',
);

// Tests assert on responses and rows, not log lines - silent keeps their output readable.
export const LOG_LEVEL_BY_ENV = {
  development: 'debug',
  test: 'silent',
  production: 'info',
} as const;
