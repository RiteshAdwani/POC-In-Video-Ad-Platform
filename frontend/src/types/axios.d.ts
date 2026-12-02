import 'axios';

declare module 'axios' {
  interface InternalAxiosRequestConfig {
    // Set once a request has been retried after a refresh, so a second 401 doesn't loop.
    isRetryAfterRefresh?: boolean;
  }
}
