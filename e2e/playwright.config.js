import { defineConfig, devices } from "@playwright/test";

// ===== E2E tests: Playwright setup =====
// Playwright starts two servers on their own ports, so they never clash with a running
// `npm run dev` (5001 / 5173):
//   - backend/test/e2e-server.js on 5101: the real backend with an in-memory MongoDB, a
//     fake Cloudinary and /api/e2e helper routes (it never touches Atlas or Cloudinary);
//   - the Vite dev server on 5174, proxying /api and /socket.io to 5101.
// Tests share one database, so they run one at a time (workers: 1) and every test
// starts from an empty database (fixtures.js resets it).
const BACKEND_PORT = 5101;
const FRONTEND_PORT = 5174;
const FRONTEND = `http://localhost:${FRONTEND_PORT}`;

export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI), // E2E tests: a stray test.only fails CI
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: FRONTEND,
    trace: "retain-on-failure", // E2E tests: a step-by-step trace of failed tests
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  // E2E tests: browsers. Desktop specs run in Chrome, Safari (WebKit: the engine whose
  // third-party-cookie rules broke login once) and Firefox; specs tagged @mobile run on
  // an Android phone (Chrome) and an iPhone (Safari) with touch. Pick one with
  // --project, e.g. `npx playwright test --project=safari`.
  projects: [
    { name: "chrome", use: { ...devices["Desktop Chrome"] }, grepInvert: /@mobile/ },
    { name: "safari", use: { ...devices["Desktop Safari"] }, grepInvert: /@mobile/ },
    // Firefox: CI only. Playwright's Firefox build doesn't start on macOS 27 ("Could not
    // find profile folder"); force it locally with E2E_FIREFOX=1.
    ...(process.env.CI || process.env.E2E_FIREFOX
      ? [{ name: "firefox", use: { ...devices["Desktop Firefox"] }, grepInvert: /@mobile/ }]
      : []),
    { name: "android", use: { ...devices["Pixel 7"] }, grep: /@mobile/ },
    { name: "iphone", use: { ...devices["iPhone 15"] }, grep: /@mobile/ },
  ],
  webServer: [
    {
      command: "node test/e2e-server.js",
      cwd: "../backend",
      url: `http://localhost:${BACKEND_PORT}/api/e2e/health`,
      env: {
        E2E_BACKEND_PORT: String(BACKEND_PORT),
        E2E_FRONTEND_ORIGIN: FRONTEND,
      },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000, // the first run downloads a MongoDB binary
      stdout: "ignore",
      stderr: "pipe",
    },
    {
      command: `npx vite --port ${FRONTEND_PORT} --strictPort`,
      cwd: "../frontend",
      url: FRONTEND,
      // E2E tests: overrides frontend/.env*, so the proxy targets the e2e backend
      env: { VITE_API_URL: `http://localhost:${BACKEND_PORT}` },
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      stdout: "ignore",
      stderr: "pipe",
    },
  ],
});
