import { defineConfig, devices } from '@playwright/test';

/**
 * Runs the REAL frontend build and the REAL API against a throwaway MongoDB.
 * Only the model is a rule-based stand-in (backend/src/e2e/scriptedModel.ts), so no key or network is needed.
 *
 *   E2E_MONGODB_URI   database the API uses. Default mongodb://127.0.0.1:27017/gigflow_e2e.
 *                     The API server DROPS it at start and refuses anything that is not a local
 *                     throwaway (name must contain "e2e" or "test"; never Atlas).
 */
const API_PORT = Number(process.env.E2E_API_PORT ?? 5100);
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 4173);
const WEB = `http://localhost:${WEB_PORT}`;
const API = `http://localhost:${API_PORT}`;
const MONGO = process.env.E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/gigflow_e2e';

export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  expect: { timeout: 7_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 3,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: WEB,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // The API's own origin, used by tests that talk to it directly.
    extraHTTPHeaders: { Accept: 'application/json' },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } }],
  webServer: [
    {
      command: 'npm run e2e:server',
      cwd: '../backend',
      url: `${API}/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: {
        E2E_MONGODB_URI: MONGO,
        PORT: String(API_PORT),
        NODE_ENV: 'development',
        // Throwaway value for this local test server only. It protects nothing.
        JWT_SECRET: 'e2e-only-not-a-real-secret-0123456789abcdef',
        CLIENT_URL: WEB,
        RATE_LIMIT_AUTH_MAX: '100000',
        RATE_LIMIT_API_MAX: '100000',
        AI_RATE_LIMIT_MAX: '10000',
        E2E_AI: process.env.E2E_AI ?? 'on',
        ENABLE_SAMPLE_DATA: 'true',
      },
    },
    {
      command: `npm run build && npx vite preview --port ${WEB_PORT} --strictPort`,
      cwd: '../frontend',
      url: WEB,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      // Cookie mode is the recommended setup; E2E_AUTH_MODE=token runs the same suite against the older bearer-token mode.
      env: { VITE_API_URL: `${API}/api`, VITE_AUTH_MODE: process.env.E2E_AUTH_MODE ?? 'cookie' },
    },
  ],
});
