import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests for CampusOps Nexus.
 *
 * The suite starts its own backend on port 8011 with a throwaway SQLite database
 * (`/tmp/campusops-e2e.db`) and its own Vite dev server on port 5180 that proxies
 * /api to that backend. No production account, database or secret is used.
 *
 * Run:  npm run test:e2e
 */
export const E2E_DB = "/tmp/campusops-e2e.db";
export const E2E_API_PORT = 8011;
export const E2E_WEB_PORT = 5180;

export default defineConfig({
  testDir: "./e2e",
  // Headless software WebGL can stall input actions for tens of seconds.
  timeout: 300_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  reporter: [["list"]],
  outputDir: "test-results",
  use: {
    baseURL: `http://127.0.0.1:${E2E_WEB_PORT}`,
    actionTimeout: 120_000,
    navigationTimeout: 120_000,
    reducedMotion: "reduce",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: {
          // Chromium's default software renderer is fast enough for the 3D scene.
          // Forcing ANGLE/SwiftShader flags makes the main thread very slow in CI.
          args: ["--no-sandbox", "--disable-dev-shm-usage"],
        },
      },
    },
  ],
  webServer: [
    {
      // Start from an empty database so the backend seeds a known dataset on boot.
      command: `rm -f ${E2E_DB} ${E2E_DB}-wal ${E2E_DB}-shm && python3 -m uvicorn app.main:app --host 127.0.0.1 --port ${E2E_API_PORT}`,
      cwd: "../backend",
      env: {
        CAMPUSOPS_DB: E2E_DB,
        CAMPUSOPS_SECRET: "e2e-test-secret-not-for-production",
        CAMPUSOPS_THROTTLE_BACKEND: "database",
        RESEND_API_KEY: "",
        WEBHOOK_URL: "",
      },
      url: `http://127.0.0.1:${E2E_API_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `npm run dev -- --port ${E2E_WEB_PORT} --strictPort`,
      cwd: ".",
      env: { VITE_API_PROXY_TARGET: `http://127.0.0.1:${E2E_API_PORT}` },
      url: `http://127.0.0.1:${E2E_WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
