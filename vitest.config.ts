import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Creates and migrates the test database once, before any test file.
    globalSetup: ['./server/src/db/test-global-setup.ts'],
  },
});
