import { createDatabase } from './db/client.ts';
import { runMigrations } from './db/run-migrations.ts';
import {
  createDatabaseIfMissing,
  databaseUrl,
  readOrCreateSecret,
  StartError,
} from './docker-setup.ts';
import { createLogger } from './logger.ts';

// Starts the server in the local Docker setup (decision 155). Not for `npm run dev`, and not for
// a real deployment. compose.yaml sets everything that is read here.

function setting(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') throw new StartError(`${name} is not set.`);
  return value;
}

async function prepare(): Promise<void> {
  const url = databaseUrl({
    host: setting('POSTGRES_HOST'),
    user: setting('POSTGRES_USER'),
    password: setting('POSTGRES_PASSWORD'),
    // Not POSTGRES_DB: that one holds the data of `npm run dev`.
    database: setting('APP_DATABASE'),
  });
  await createDatabaseIfMissing(url);

  const logger = createLogger({ level: 'info' });
  const database = createDatabase({
    url,
    onIdleError: (err) => {
      logger.error({ err }, 'database connection lost');
    },
  });
  try {
    await runMigrations(database.db);
  } catch (err) {
    logger.error({ err }, 'migration failed');
    throw new StartError('The database could not be updated. The line above says why.');
  } finally {
    await database.close();
  }

  process.env.DATABASE_URL = url;
  process.env.VERIFICATION_CODE_SECRET = await readOrCreateSecret(setting('SECRET_FILE'));
}

try {
  await prepare();
} catch (error) {
  if (!(error instanceof StartError)) throw error;
  console.error(`Loopline did not start. ${error.message}`);
  process.exit(1);
}
// Only now, so the server never answers before the tables are ready.
await import('./index.ts');
