import { z } from 'zod';

const databaseSchema = z.object({
  DATABASE_URL: z.url({
    protocol: /^postgres(ql)?$/,
    error: 'must be a URL that starts with postgres://',
  }),
});

const configSchema = databaseSchema.extend({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  HOST: z.string().min(1).default('127.0.0.1'),
  // Environment variables are always strings, so coerce turns "3000" into 3000 before checking.
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type Config = {
  nodeEnv: z.infer<typeof configSchema>['NODE_ENV'];
  host: string;
  port: number;
  logLevel: z.infer<typeof configSchema>['LOG_LEVEL'];
  /** Holds the password. Never log or print it. */
  databaseUrl: string;
};

export class ConfigError extends Error {
  override name = 'ConfigError';
}

type Env = Record<string, string | undefined>;

function parseEnvironment<T>(schema: z.ZodType<T>, env: Env): T {
  const result = schema.safeParse(env);

  if (!result.success) {
    // Only the variable name and the rule it broke. Never the value: it may be a secret.
    const lines = result.error.issues.map(
      (issue) => `  - ${issue.path.join('.')}: ${issue.message}`,
    );
    throw new ConfigError(`Invalid environment configuration:\n${lines.join('\n')}`);
  }

  return result.data;
}

// Takes the environment as a parameter, not process.env directly, so tests can pass their own.
export function loadConfig(env: Env): Config {
  const values = parseEnvironment(configSchema, env);
  return {
    nodeEnv: values.NODE_ENV,
    host: values.HOST,
    port: values.PORT,
    logLevel: values.LOG_LEVEL,
    databaseUrl: values.DATABASE_URL,
  };
}

// For the migration command, which needs the database and nothing else from the config.
export function loadDatabaseUrl(env: Env): string {
  return parseEnvironment(databaseSchema, env).DATABASE_URL;
}
