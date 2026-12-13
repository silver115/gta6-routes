import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  testMatch: '*.spec.js',
  use: {
    baseURL: process.env.BASE_URL ?? 'http://localhost:8000/',
    viewport: { width: 412, height: 915 },
    hasTouch: true,
    // Edge is already on the PC; CI installs Chromium
    channel: process.env.CI ? undefined : 'msedge',
  },
  webServer: process.env.BASE_URL ? undefined
    : { command: 'node tests/serve.js', port: 8000, reuseExistingServer: !process.env.CI },
});
