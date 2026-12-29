import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: 'http://127.0.0.1:47311', trace: 'retain-on-failure', launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] } },
  webServer: { command: 'npx vite preview --port 47311 --host 127.0.0.1 --strictPort', url: 'http://127.0.0.1:47311', reuseExistingServer: false, timeout: 60_000 },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } } },
    { name: 'phone-landscape', use: { ...devices['Pixel 7 landscape'], viewport: { width: 844, height: 390 } } },
    { name: 'phone-portrait', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } } },
  ],
});
