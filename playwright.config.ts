import { defineConfig } from '@playwright/test';
const installed = process.env.ATLAS_URL;
if (installed && !/^http:\/\/127\.0\.0\.1:\d{2,5}\/?$/.test(installed))
  throw new Error('Expected an isolated loopback origin');
export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: false,
  workers: 1,
  timeout: 120000,
  expect: { timeout: 10000 },
  reporter: [['list'], ['json', { outputFile: 'test-results/browser.json' }]],
  use: {
    baseURL: installed ?? 'http://127.0.0.1:5178',
    channel: process.env.PLAYWRIGHT_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined),
    viewport: { width: 1440, height: 1000 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure', // Legacy dev-only tests call the Web Audio API from page.evaluate.
    // Installed journeys use real user gestures and default playback policy.
    launchOptions: { args: installed ? [] : ['--autoplay-policy=no-user-gesture-required', '--disable-gpu'] },
  },
  webServer: installed
    ? undefined
    : {
        command: 'npm run dev -- --host 127.0.0.1 --port 5178 --strictPort',
        url: 'http://127.0.0.1:5178',
        reuseExistingServer: false,
        timeout: 60000,
      },
});
