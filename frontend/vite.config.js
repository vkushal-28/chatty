import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Safari login fix: in development the browser only talks to the Vite dev server, which
// forwards /api and /socket.io to the backend (VITE_API_URL, else the local backend).
// The jwt cookie then belongs to the page's own site (localhost:5173), so Safari keeps
// it. Calling a backend on another site directly makes it a third-party cookie, which
// Safari blocks: login "succeeds" but every later request is unauthenticated.

// Safari login fix: the dev server is plain http, so a cookie from an https backend
// (Secure; SameSite=None) is rewritten to one the browser accepts on http://localhost
const makeCookieFirstParty = (proxy) => {
  proxy.on("proxyRes", (proxyRes) => {
    const cookies = proxyRes.headers["set-cookie"];
    if (!cookies) return;
    proxyRes.headers["set-cookie"] = cookies.map((cookie) =>
      cookie
        .replace(/;\s*Secure/gi, "")
        .replace(/;\s*Domain=[^;]*/gi, "")
        .replace(/SameSite=None/gi, "SameSite=Lax")
    );
  });
};

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname); // reads frontend/.env*
  const target = (env.VITE_API_URL || "http://localhost:5001").replace(/\/+$/, "");
  const proxyOptions = {
    target,
    changeOrigin: true, // hosted backends route by Host header
    secure: true,
    configure: makeCookieFirstParty,
  };

  return {
    plugins: [react(), tailwindcss()],
    server: {
      proxy: {
        "/api": proxyOptions,
        "/socket.io": { ...proxyOptions, ws: true }, // Safari login fix: realtime too
      },
    },
  };
});
