import { defineConfig } from 'drizzle-kit';

// Only `generate` uses this file, and it needs no database, so there is no URL here.
// Migrations are applied by src/db/migrate.ts.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
});
