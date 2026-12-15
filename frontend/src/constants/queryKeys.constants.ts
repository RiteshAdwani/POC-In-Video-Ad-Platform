export const QueryKeys = {
  LOGIN: 'login',
  LOGOUT: 'logout',
  LOGOUT_ALL: 'logoutAll',
  AUTH_PROVIDERS: 'authProviders',
  VIDEOS: 'videos',
  ADS: 'ads',
  AD_PLACEMENTS: 'adPlacements',
  AD_PLACEMENTS_BY_AD: 'adPlacementsByAd',
  PUBLIC_VIDEOS: 'publicVideos',
  PLAYBACK_CONFIG: 'playbackConfig',
  DASHBOARD: 'dashboard',
} as const;

export type QueryKeys = (typeof QueryKeys)[keyof typeof QueryKeys];
