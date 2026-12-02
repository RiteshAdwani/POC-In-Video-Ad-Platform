import { useMutation } from '@tanstack/react-query';
import { axiosInstance } from '../../../api/axiosInstance';
import { ApiRoutes } from '../../../constants/apiRoutes.constants';
import { QueryKeys } from '../../../constants/queryKeys.constants';
import { WITH_REFRESH_COOKIE } from '../../../constants/auth.constants';
import { handleAxiosError } from '../../../lib/axiosError';
import { handleAxiosSuccess } from '../../../lib/axiosSuccess';
import type { ApiResponseBody } from '../../../types/apiResponse.types';
import type { LoginRequestDto, LoginResponseDto } from '../../../dtos/login.dto';

/**
 * @description Verifies a user's credentials; the backend returns an access token and sets the
 * refresh cookie. Storing the token and redirecting are the caller's job (via AuthContext, in
 * SignInForm's own onSuccess) - this hook only owns the request itself and the pass/fail toast.
 */
export const useLoginMutation = () =>
  useMutation({
    mutationKey: [QueryKeys.LOGIN],
    mutationFn: (payload: LoginRequestDto) =>
      axiosInstance.post<ApiResponseBody<LoginResponseDto>>(
        ApiRoutes.login(),
        payload,
        WITH_REFRESH_COOKIE,
      ),
    onSuccess: handleAxiosSuccess,
    onError: handleAxiosError,
  });
