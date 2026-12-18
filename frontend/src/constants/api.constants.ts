// Same origin as the app: Vite's dev proxy or nginx forwards /api to the backend, so the browser
// sees one site and sends the refresh cookie. The version segment is appended in axiosInstance.ts.
export const API_BASE_URL = '/api';
