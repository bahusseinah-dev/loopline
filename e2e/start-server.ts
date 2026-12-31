import { randomBytes } from 'node:crypto';
import {
  prepareTestDatabase,
  readTestSetting,
  readTestUrl,
} from '../server/src/db/prepare-test-database.ts';
import { API_PORT, WEB_PORT } from './ports.ts';

// The API for the browser tests, on an empty database of its own (decision 143). It starts here
// and not in Playwright's global setup, because Playwright starts its servers before that.
// This process alone reads the database URL. The tests and their report never see it.

// Not the database of Vitest, which empties it while its own tests run.
const url = new URL(readTestUrl());
url.pathname = '/loopline_e2e_test';
await prepareTestDatabase(url.href, { empty: true });

// Every setting of server/src/config.ts, so nothing comes from .env or the terminal by accident.
Object.assign(process.env, {
  NODE_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: String(API_PORT),
  // Each test sends its own X-Forwarded-For, so the tests do not share a limit (decision 141).
  TRUST_PROXY_HOPS: '1',
  LOG_LEVEL: 'error',
  DATABASE_URL: url.href,
  // Always this machine, so a test can never reach a real mail server.
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: readTestSetting('SMTP_PORT') ?? '1025',
  EMAIL_FROM: 'Loopline <no-reply@loopline.test>',
  APP_URL: `http://127.0.0.1:${String(WEB_PORT)}`,
  VERIFICATION_CODE_SECRET: randomBytes(32).toString('hex'),
});
await import('../server/src/index.ts');
