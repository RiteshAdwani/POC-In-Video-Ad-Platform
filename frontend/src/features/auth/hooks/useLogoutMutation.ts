import { useMutation } from '@tanstack/react-query';
import { axiosInstance } from '../../../api/axiosInstance';
import { ApiRoutes } from '../../../constants/apiRoutes.constants';
import { QueryKeys } from '../../../constants/queryKeys.constants';
import { WITH_REFRESH_COOKIE } from '../../../constants/auth.constants';
import { handleAxiosError } from '../../../lib/axiosError';

/**
 * @description Revokes this browser's session on the backend and clears the refresh cookie.
 * Ending the local session is the caller's job, and happens even if this request fails.
 */
export const useLogoutMutation = () =>
  useMutation({
    mutationKey: [QueryKeys.LOGOUT],
    mutationFn: () => axiosInstance.post(ApiRoutes.logout(), undefined, WITH_REFRESH_COOKIE),
    onError: handleAxiosError,
  });
