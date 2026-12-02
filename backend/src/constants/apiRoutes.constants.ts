const API_PREFIX = '/api/v1';

// Where each router is mounted in app.ts.
export const ApiRoutePrefixes = {
  AUTH: `${API_PREFIX}/auth`,
  VIDEOS: `${API_PREFIX}/videos`,
  ADVERTISEMENTS: `${API_PREFIX}/advertisements`,
  DASHBOARD: `${API_PREFIX}/dashboard`,
  AGGREGATION: `${API_PREFIX}/aggregation`,
  PUBLIC: `${API_PREFIX}/public`,
} as const;
