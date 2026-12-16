import { defineConfig, devices } from '@playwright/test'

// E2E_BASE_URL: the app behind nginx, e.g. the dev server through the SSH tunnel.
// lifecycle.spec.js changes data and only runs with E2E_LIFECYCLE=1 against a
// database reset by `npm run e2e:seed`; smoke.spec.js is read-mostly and safe on dev.
export default defineConfig({
  testDir: 'e2e',
  timeout: 150000,
  expect: { timeout: 10000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:8080/app/',
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    acceptDownloads: true,
    // Without a UTF-8 locale (bare containers) Chromium renames non-ASCII downloads to "download".
    launchOptions: { env: { ...process.env, LANG: process.env.LANG || 'C.UTF-8' } },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1360, height: 900 } } }],
})
