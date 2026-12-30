import { randomUUID } from 'node:crypto';
import { test as base } from '@playwright/test';

export { expect } from '@playwright/test';

let testsInThisWorker = 0;

export const test = base.extend({
  // An IP address that no other test of this run has, so the limits per IP never meet (D141).
  // workerIndex is never used twice, also not after a worker was restarted.
  extraHTTPHeaders: async ({ extraHTTPHeaders }, use, { workerIndex }) => {
    const n = testsInThisWorker++;
    const address = `10.${String(workerIndex % 256)}.${String(n >> 8)}.${String(n & 255)}`;
    await use({ ...extraHTTPHeaders, 'X-Forwarded-For': address });
  },
});

/** Never used before, so a test finds its own email, and the limits per address never meet. */
export const newEmailAddress = () => `e2e-${randomUUID()}@example.com`;
