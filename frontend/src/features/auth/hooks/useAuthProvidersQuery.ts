import { useQuery } from '@tanstack/react-query';
import { axiosInstance } from '../../../api/axiosInstance';
import { ApiRoutes } from '../../../constants/apiRoutes.constants';
import { QueryKeys } from '../../../constants/queryKeys.constants';
import type { ApiResponseBody } from '../../../types/apiResponse.types';
import type { AuthProvidersResponseDto } from '../../../dtos/authProviders.dto';

/**
 * @description Fetches the sign-in providers the API has switched on. They only change on a
 * deploy, so one fetch per page load is enough.
 */
export const useAuthProvidersQuery = () =>
  useQuery({
    queryKey: [QueryKeys.AUTH_PROVIDERS],
    queryFn: async () => {
      const response = await axiosInstance.get<ApiResponseBody<AuthProvidersResponseDto>>(
        ApiRoutes.getAuthProviders(),
      );
      return response.data.data.providers;
    },
    staleTime: Infinity,
  });
