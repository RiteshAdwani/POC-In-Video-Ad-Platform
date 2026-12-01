import { useMutation } from '@tanstack/react-query';
import { axiosInstance } from '../../../api/axiosInstance';
import { ApiRoutes } from '../../../constants/apiRoutes.constants';
import { QueryKeys } from '../../../constants/queryKeys.constants';
import { WITH_REFRESH_COOKIE } from '../../../constants/auth.constants';
import { handleAxiosError } from '../../../lib/axiosError';
import { handleAxiosSuccess } from '../../../lib/axiosSuccess';

/**
 * @description Revokes every session the user has, on every device. Other devices find out on
 * their next refresh, within one access-token lifetime.
 */
export const useLogoutAllMutation = () =>
  useMutation({
    mutationKey: [QueryKeys.LOGOUT_ALL],
    mutationFn: () => axiosInstance.post(ApiRoutes.logoutAll(), undefined, WITH_REFRESH_COOKIE),
    onSuccess: handleAxiosSuccess,
    onError: handleAxiosError,
  });
