import { defineConfig, devices } from '@playwright/test';

/** Ports of their own, so the tests never meet a server that somebody works with. */
const MOCK = 'http://localhost:5183';
const REAL = 'http://localhost:4183';
const API_PORT = '3183';

const laptop = { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } };
const phone = { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } };
const onMock = { testIgnore: 'api.spec.ts', use: { baseURL: MOCK } };
const onApi = { testIgnore: ['recovery.spec.ts', 'turns.spec.ts'], use: { baseURL: REAL } };

/**
 * The user journeys at a laptop and a phone size, twice: on the mock, and as the production build
 * on the real API with its database. There, only services outside of Snaptrip are replaced.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  workers: 6,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  use: {
    locale: 'en-GB',
    trace: 'retain-on-failure',
    actionTimeout: 8000,
    navigationTimeout: 15_000,
  },
  projects: [
    { name: 'laptop', ...onMock, use: { ...laptop, ...onMock.use } },
    { name: 'phone', ...onMock, use: { ...phone, ...onMock.use } },
    { name: 'api laptop', ...onApi, use: { ...laptop, ...onApi.use } },
    { name: 'api phone', ...onApi, use: { ...phone, ...onApi.use } },
  ],
  webServer: [
    {
      // Beside `pnpm dev`, which Vite would not allow by itself. Each provider has its own cache.
      command: 'vite --bypass-lock',
      env: { VITE_DATA_PROVIDER: 'mock', WEB_PORT: new URL(MOCK).port },
      url: MOCK,
      reuseExistingServer: true,
    },
    {
      // Needs PostgreSQL: pnpm db:up && pnpm db:test:reset && pnpm db:test:migrate
      command: 'node e2e/api.mjs',
      env: { API_PORT, APP_ORIGIN: REAL },
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
    },
    {
      command: `vite build --outDir dist/e2e && vite preview --outDir dist/e2e --port ${new URL(REAL).port} --strictPort`,
      env: { VITE_DATA_PROVIDER: 'http', API_PORT },
      url: REAL,
    },
  ],
});
