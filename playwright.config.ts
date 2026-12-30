import { defineConfig, devices } from '@playwright/test';
import { API_PORT, WEB_PORT } from './e2e/ports.ts';

const api = `http://127.0.0.1:${String(API_PORT)}`;
const web = `http://127.0.0.1:${String(WEB_PORT)}`;

// CI keeps the report of a failed run, and anybody may download it: the repository is public.
// So nothing here or in the tests may read a secret (decision 143).
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: process.env.CI !== undefined,
  // A test that passes only the second time has a problem, and a retry would hide it.
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  // Would put the name and email of the commit's author into the report.
  captureGitInfo: { commit: false, diff: false },
  use: {
    baseURL: web,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: devices['Desktop Chrome'] }],
  // Both stop the run when their port is taken. A server that already runs is never used: it
  // could be the one of `npm run dev`, with real development data.
  webServer: [
    {
      name: 'api',
      command: 'node e2e/start-server.ts',
      url: `${api}/health`,
      reuseExistingServer: false,
      stdout: 'pipe',
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    },
    {
      // The built app, because Vite allows only one dev server per project.
      name: 'web',
      command: `npx vite build && npx vite preview --host 127.0.0.1 --port ${String(WEB_PORT)} --strictPort`,
      cwd: './web',
      // vite.config.ts sends /api to this port.
      env: { PORT: String(API_PORT) },
      url: web,
      reuseExistingServer: false,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    },
  ],
});
