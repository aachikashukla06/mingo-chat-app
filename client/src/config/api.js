import axios from "axios";

export const backendUrl = import.meta.env.PROD
  ? window.location.origin
  : import.meta.env.VITE_BACKEND_URL || `http://${window.location.hostname}:4500`;

export const assetUrl = (value = "") => value.startsWith("/") ? `${backendUrl}${value}` : value;

const api = axios.create({
  baseURL: backendUrl,
  withCredentials: true,
});

api.interceptors.response.use(undefined, async (error) => {
  const config = error.config;
  if (error.response?.data?.code !== "DATABASE_WAKING" || !config || (config._wakeRetries || 0) >= 6) throw error;
  config._wakeRetries = (config._wakeRetries || 0) + 1;
  await new Promise((resolve) => window.setTimeout(resolve, Math.min(1800, 350 * config._wakeRetries)));
  return api(config);
});

export default api;
