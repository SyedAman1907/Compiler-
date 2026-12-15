/// <reference types="vite/client" />
import axios, { type AxiosInstance } from "axios";

const API_BASE = import.meta.env.VITE_API_URL || "/api";

const api: AxiosInstance = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("cynex-auth");
  if (token) {
    try {
      const parsed = JSON.parse(token);
      if (parsed.token) {
        config.headers.Authorization = `Bearer ${parsed.token}`;
      }
    } catch {
      // ignore
    }
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  async (err) => {
    const original = err.config;
    if (err.response?.status === 401 && !original._retry) {
      original._retry = true;
      try {
        await axios.post(`${API_BASE}/auth/refresh`, {}, { withCredentials: true, baseURL: API_BASE });
        return api(original);
      } catch {
        localStorage.removeItem("cynex-auth");
        window.location.href = "/login";
      }
    }
    return Promise.reject(err);
  }
);

export { api };
export default api;
