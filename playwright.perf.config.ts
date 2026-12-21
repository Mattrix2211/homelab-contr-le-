import { defineConfig } from '@playwright/test';
// Manual performance runs: no dev server, the target build is served by `vite preview` and named by PERF_URL.
export default defineConfig({ testDir: './tests/e2e', testMatch: /(perf-browser|compare)-b305e\.spec\.ts/, workers: 1, use: { baseURL: process.env.PERF_URL ?? 'http://127.0.0.1:4173', launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] } : {} }, reporter: [['list']] });
