import axios from "axios";

// Safari login fix: where the backend is, as seen by the browser.
// - development: "" (same origin); the Vite dev server proxies /api and /socket.io to the
//   backend, so the jwt cookie is first-party (see vite.config.js)
// - production: VITE_API_URL if the backend is hosted separately (e.g.
//   https://my-api.onrender.com), else "" (the backend serves this frontend itself)
export const API_ORIGIN =
  import.meta.env.MODE === "development"
    ? ""
    : (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");

export const axiosInstance = axios.create({
  baseURL: `${API_ORIGIN}/api`,
  withCredentials: true,
});

// ===== Session expiry: one place reacts when the server says "not logged in" =====
// useAuthStore registers the handler (set here to avoid a circular import). Auth
// endpoints are excluded: their 401s are handled where they're called.
let onUnauthorized = null;
export const setUnauthorizedHandler = (handler) => {
  onUnauthorized = handler;
};

const AUTH_PATHS = ["/auth/login", "/auth/signup", "/auth/check", "/auth/logout"];

axiosInstance.interceptors.response.use(
  (response) => response,
  (error) => {
    const isAuthCall = AUTH_PATHS.some((p) => error.config?.url?.startsWith(p));
    if (error.response?.status === 401 && !isAuthCall) {
      error.isSessionExpired = true; // Session expiry: callers skip their own error toast
      onUnauthorized?.();
    }
    return Promise.reject(error);
  }
);
