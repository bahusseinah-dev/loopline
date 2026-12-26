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
        },
      },
      // Has its own settings, in web/vite.config.ts: a simulated browser, and no database.
      './web',
    ],
  },
});
