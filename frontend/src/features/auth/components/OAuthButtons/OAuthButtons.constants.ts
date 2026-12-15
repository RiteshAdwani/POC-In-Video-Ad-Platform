import { GoogleOutlined } from '@ant-design/icons';

// Keyed by provider id; anything unlisted falls back to OAUTH_FALLBACK_ICON.
export const OAUTH_PROVIDER_ICONS: Record<string, typeof GoogleOutlined> = {
  google: GoogleOutlined,
};

export { LoginOutlined as OAUTH_FALLBACK_ICON } from '@ant-design/icons';
