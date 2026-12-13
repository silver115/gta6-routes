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
    : { command: 'python -m http.server 8000 -d site', port: 8000, stderr: 'ignore', reuseExistingServer: !process.env.CI },
});
