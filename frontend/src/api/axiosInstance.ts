import axios from 'axios';
import { ApiRoutes } from '../constants/apiRoutes.constants';
import { API_BASE_URL } from '../constants/api.constants';
import { ROUTES_WITHOUT_REFRESH_RETRY, WITH_REFRESH_COOKIE } from '../constants/auth.constants';
import { getAccessToken, setAccessToken } from '../lib/authToken';
import { notifyUnauthorized } from '../lib/authEvents';
import type { ApiResponseBody } from '../types/apiResponse.types';
import type { RefreshResponseDto } from '../dtos/login.dto';

/**
 * @description The one shared HTTP client for the app - every request goes through this, so
 * base URL/interceptor changes happen in one place.
 */
export const axiosInstance = axios.create({
  baseURL: `${API_BASE_URL}/v1`,
});

let refreshInFlight: Promise<string> | null = null;

/**
 * @description Trades the refresh cookie for a new access token. Every caller that arrives while a
 * refresh is running shares it, so ten parallel 401s (or StrictMode's double mount) send one
 * request, not ten - several at once would look like token reuse to the backend.
 */
export const refreshAccessToken = (): Promise<string> => {
  refreshInFlight ??= axiosInstance
    .post<ApiResponseBody<RefreshResponseDto>>(ApiRoutes.refresh(), undefined, WITH_REFRESH_COOKIE)
    .then((response) => {
      const { accessToken } = response.data.data;
      setAccessToken(accessToken);
      return accessToken;
    })
    .finally(() => {
      refreshInFlight = null;
    });
  return refreshInFlight;
};

/**
 * @description Attaches the access token to every outgoing request, if there is one - requests
 * made while logged out (e.g. login itself) simply go without the header.
 */
axiosInstance.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

/**
 * @description On a 401, refreshes once and retries the request with the new token. If the refresh
 * itself fails the session is over, so AuthContext is told to log out.
 */
axiosInstance.interceptors.response.use(
  (response) => response,
  async (error) => {
    const request = error.config;
    const skipsRefresh = ROUTES_WITHOUT_REFRESH_RETRY.includes(request?.url);
    if (error.response?.status !== 401 || !request || skipsRefresh || request.isRetryAfterRefresh) {
      throw error;
    }

    try {
      await refreshAccessToken();
    } catch {
      notifyUnauthorized();
      throw error;
    }
    request.isRetryAfterRefresh = true;
    return axiosInstance(request);
  },
);
