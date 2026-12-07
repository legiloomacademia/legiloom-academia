// Playwright test suite for the Legiloom Academia demo.
// Runs against a local Wrangler server (started automatically) with a local D1 database.
// The tests reset the demo data, so they never run against the live site.
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.PORT || 8788);
const BASE = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './tests',
  // One worker, in file order: every spec resets the shared local database first.
  fullyParallel: false,
  workers: 1,
  timeout: 240_000,
  expect: { timeout: 8_000 },
  retries: process.env.CI ? 1 : 0,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    acceptDownloads: true,
    // Talk to the local server directly even when a system proxy is set.
    launchOptions: { args: ['--no-proxy-server'] },
  },
  projects: [
    // API, Zoom-link and live-chat specs run once (desktop); the layout audit is phone-only.
    { name: 'desktop', testIgnore: /07-phone-layout/, use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } },
    { name: 'phone', testIgnore: /0[124]-/, use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: {
    command: `npx wrangler pages dev public --d1=DB --binding DEMO_MODE=true --binding OTP_IP_LIMIT=1000 --port ${PORT} --ip 127.0.0.1`,
    url: `${BASE}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    stdout: 'ignore',
    stderr: 'ignore',
  },
});
