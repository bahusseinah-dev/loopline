import type { TestProject } from 'vitest/node';
import { prepareTestDatabase, readTestSetting, readTestUrl } from './prepare-test-database.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    testDatabaseUrl: string;
    /** Where the tests reach Mailpit. Used by smtp-sender.test.ts only. */
    mailpit: { host: string; smtpPort: number; uiPort: number };
  }
}

// Vitest runs this once, before any test file.
export default async function setup(project: TestProject): Promise<void> {
  const url = readTestUrl();
  await prepareTestDatabase(url);

  project.provide('testDatabaseUrl', url);
  project.provide('mailpit', {
    // Always this machine. SMTP_HOST is ignored, so a test can never reach a real mail server.
    host: '127.0.0.1',
    // The same defaults as compose.yaml.
    smtpPort: Number(readTestSetting('SMTP_PORT') ?? 1025),
    uiPort: Number(readTestSetting('MAILPIT_UI_PORT') ?? 8025),
  });
}
