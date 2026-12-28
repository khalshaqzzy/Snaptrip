import { defineConfig, devices } from '@playwright/test';

/** The browser key for Google Maps only works on 5173; tests need no map, so any port will do. */
const url = `http://localhost:${process.env.WEB_PORT ?? 5173}`;

/** The four user journeys on the mock provider, at a laptop and a phone size. */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  workers: 6,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  use: {
    baseURL: url,
    locale: 'en-GB',
    trace: 'retain-on-failure',
    actionTimeout: 8000,
    navigationTimeout: 15_000,
  },
  projects: [
    {
      name: 'laptop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'phone',
      use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } },
    },
  ],
  webServer: {
    command: 'pnpm dev',
    url,
    reuseExistingServer: true,
  },
});
