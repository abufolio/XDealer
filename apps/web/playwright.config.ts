import { defineConfig, devices } from '@playwright/test';

const isIntegration = process.env.E2E_MODE === 'integration';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  // Tests share one disposable database in integration mode. A single worker
  // guarantees deterministic order; per-test fixtures keep them independent.
  ...(isIntegration ? { workers: 1 } : {}),
  retries: 0,
  outputDir: '../../e2e-artifacts/playwright',
  reporter: [
    ['html', { open: 'never', outputFolder: '../../e2e-artifacts/playwright-report' }],
    ['list'],
  ],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium-mocked',
      testMatch: /e2e\/mocked\/.*\.spec\.ts/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'chromium-visual',
      testMatch: /e2e\/visual\/.*\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], trace: 'on' },
    },
    {
      name: 'chromium-integration',
      testMatch: /e2e\/integration\/.*\.spec\.ts/,
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'pnpm start',
    url: 'http://127.0.0.1:3000',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
