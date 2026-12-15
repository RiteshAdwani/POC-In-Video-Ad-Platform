import { Button, Divider, Flex } from 'antd';
import { axiosInstance } from '../../../../api/axiosInstance';
import { ApiRoutes } from '../../../../constants/apiRoutes.constants';
import { useAuthProvidersQuery } from '../../hooks/useAuthProvidersQuery';
import { OAUTH_FALLBACK_ICON, OAUTH_PROVIDER_ICONS } from './OAuthButtons.constants';
import './OAuthButtons.css';

/**
 * @description "Continue with ..." buttons for each enabled provider. Plain links, not API calls:
 * sign-in is a full-page trip to the provider and back. Renders nothing if none are enabled or the
 * list fails to load, so email sign-in still works.
 */
export const OAuthButtons = () => {
  const { data: providers } = useAuthProvidersQuery();

  if (!providers?.length) {
    return null;
  }

  return (
    <>
      <Flex vertical gap={12} className="oauth-buttons">
        {providers.map((provider) => {
          const Icon = OAUTH_PROVIDER_ICONS[provider.id] ?? OAUTH_FALLBACK_ICON;
          return (
            <Button
              key={provider.id}
              size="large"
              block
              icon={<Icon />}
              href={axiosInstance.getUri({ url: ApiRoutes.startOAuth(provider.id) })}
            >
              Continue with {provider.name}
            </Button>
          );
        })}
      </Flex>

      <Divider className="oauth-buttons__divider">or use your email</Divider>
    </>
  );
};
