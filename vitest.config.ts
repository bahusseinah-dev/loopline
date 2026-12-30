import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'server',
          include: ['{server,shared}/src/**/*.test.ts'],
          // Creates and migrates the test database once, before any server test file.
          globalSetup: ['./server/src/db/test-global-setup.ts'],
          // Database tests take turns (see withCommits), and the wait for a turn counts as time of
          // the test. It was 3 seconds on an idle computer, and more than the default limit of 5
          // on a busy one. A test that really hangs still fails, only later.
          testTimeout: 20_000,
        },
      },
      // Has its own settings, in web/vite.config.ts: a simulated browser, and no database.
      './web',
    ],
  },
});
