import { ConfigError, loadDatabaseUrl } from '../config.ts';
import { createLogger } from '../logger.ts';
import { createDatabase } from './client.ts';
import { runMigrations } from './run-migrations.ts';

const logger = createLogger({ level: 'info' });

function readUrl(): string {
  try {
    return loadDatabaseUrl(process.env);
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
}

const database = createDatabase({
  url: readUrl(),
  onIdleError: (err) => {
    logger.error({ err }, 'database connection lost');
  },
});

try {
  await runMigrations(database.db);
  logger.info('migrations are up to date');
} catch (err) {
  logger.error({ err }, 'migration failed');
  process.exitCode = 1;
} finally {
  await database.close();
}
