/// <reference types="vite/client" />
import axios, { type AxiosInstance } from "axios";
import { useAuthStore } from "@/stores/authStore";

const API_BASE = import.meta.env.VITE_API_URL || "/api";

const api: AxiosInstance = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
  timeout: 20000,
  headers: {
    "Content-Type": "application/json",
  },
});

api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().token;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

const AUTH_SKIP_REFRESH_PATHS = [
  "/auth/login",
  "/auth/student/dob-login",
  "/auth/refresh",
  "/auth/logout",
  "/auth/forgot-password",
  "/auth/reset-password",
];

let activeRefreshPromise: Promise<string | null> | null = null;

async function refreshAccessTokenSingleFlight(): Promise<string | null> {
  if (!activeRefreshPromise) {
    activeRefreshPromise = axios
      .post(`${API_BASE}/auth/refresh`, {}, { withCredentials: true })
      .then((refreshRes) => {
        const newAccessToken =
          refreshRes.data?.data?.accessToken || refreshRes.data?.data?.token || null;
        if (newAccessToken) {
          const { user, student, setAuth } = useAuthStore.getState();
          if (user) {
            setAuth(user, newAccessToken, student);
          }
        }
        return newAccessToken;
      })
      .finally(() => {
        activeRefreshPromise = null;
      });
  }
  return activeRefreshPromise;
}

api.interceptors.response.use(
  (res) => res,
  async (err) => {
    const original = err.config;
    const url: string = original?.url || "";
    const isAuthEndpoint = AUTH_SKIP_REFRESH_PATHS.some((p) => url.includes(p));

    if (err.response?.status === 401 && !original?._retry && !isAuthEndpoint) {
      original._retry = true;
      try {
        const newAccessToken = await refreshAccessTokenSingleFlight();
        if (!newAccessToken) {
          useAuthStore.getState().clearAuth();
          if (window.location.pathname !== "/login" && window.location.pathname !== "/") {
            window.location.replace("/login");
          }
          return Promise.reject(err);
        }
        original.headers.Authorization = `Bearer ${newAccessToken}`;
        return api(original);
      } catch {
        useAuthStore.getState().clearAuth();
        if (window.location.pathname !== "/login" && window.location.pathname !== "/") {
          window.location.replace("/login");
        }
      }
    }
    return Promise.reject(err);
  }
);

export { api };
export default api;
