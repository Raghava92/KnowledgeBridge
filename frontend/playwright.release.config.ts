import { defineConfig, devices } from '@playwright/test';

// KB_E2E_BASE_URL checks a production build that is already being served (for example `vite preview` on port 5199).
const external = process.env.KB_E2E_BASE_URL;

export default defineConfig({
  testDir: './e2e',
  testMatch: ['appearance-release.spec.ts', 'startup-budget.spec.ts'],
  workers: 1,
  reporter: 'list',
  use: { baseURL: external ?? 'http://127.0.0.1:5194', ...devices['Desktop Chrome'] },
  ...(external
    ? {}
    : {
        webServer: {
          command: 'npm run preview -- --host 127.0.0.1 --port 5194 --strictPort',
          url: 'http://127.0.0.1:5194',
          reuseExistingServer: false,
        },
      }),
});
