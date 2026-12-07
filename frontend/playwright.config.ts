import { defineConfig, devices } from '@playwright/test';

// KB_E2E_BASE_URL runs the specs against a server that is already running (for example the demo on port 5199).
const external = process.env.KB_E2E_BASE_URL;

export default defineConfig({
  testDir: './e2e',
  testIgnore: ['startup-budget.spec.ts'],
  fullyParallel: true,
  workers: 1,
  timeout: 45_000,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: 'list',
  use: { baseURL: external ?? 'http://127.0.0.1:5173', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  ...(external
    ? {}
    : {
        webServer: {
          command: 'npm run dev',
          url: 'http://127.0.0.1:5173',
          reuseExistingServer: !process.env.CI,
        },
      }),
});
