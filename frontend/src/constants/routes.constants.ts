export const Routes = {
  HOME: '/',
  PLAY: '/play/:videoId',
  LOGIN: '/login',
  AUTH_CALLBACK: '/auth/callback',
  VIDEOS: '/videos',
  VIDEO_DETAILS: '/videos/:videoId',
  ADS: '/ads',
  AD_DETAILS: '/ads/:adId',
  DASHBOARD: '/dashboard',
} as const;
