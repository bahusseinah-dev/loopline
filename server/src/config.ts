import { z } from 'zod';

const databaseSchema = z.object({
  DATABASE_URL: z.url({
    protocol: /^postgres(ql)?$/,
    error: 'must be a URL that starts with postgres://',
  }),
});

// A bare address, or a name with the address in angle brackets.
const FROM_ADDRESS = /^(?:[^<>\r\n]+ <[^<>\s@]+@[^<>\s@]+>|[^<>\s@]+@[^<>\s@]+)$/;

// No defaults: a wrong mail server should stop the start, not fail on the first sign-up.
const emailSchema = z.object({
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535),
  EMAIL_FROM: z.string().regex(FROM_ADDRESS, 'must look like: Name <address@example.com>'),
});

const APP_URL_RULE = 'must be an address such as https://loopline.example, without a path';

const configSchema = databaseSchema.extend({
  ...emailSchema.shape,
  // Where people open the app: links in emails begin with it. Not taken from the `Host` header of
  // a request, because anybody can write there what they want.
  APP_URL: z
    .url({ protocol: /^https?$/, error: APP_URL_RULE })
    // The href of an origin is the origin and a slash. Anything else in the address makes it longer.
    .refine(
      (url) => URL.canParse(url) && new URL(url).href === `${new URL(url).origin}/`,
      APP_URL_RULE,
    )
    .transform((url) => new URL(url).origin),
  // No default, so a server can never run with a secret that everybody can read in the code.
  VERIFICATION_CODE_SECRET: z.string().min(32),
  NODE_ENV: z.enum(['development', 'test', 'production']),
  HOST: z.string().min(1).default('127.0.0.1'),
  // Environment variables are always strings, so coerce turns "3000" into 3000 before checking.
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  // How many proxies stand in front of the server. Each adds the address it saw to
  // X-Forwarded-For. A number that is too high lets anybody invent their IP address.
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type EmailConfig = {
  smtpHost: string;
  smtpPort: number;
  emailFrom: string;
};

export type Config = EmailConfig & {
  nodeEnv: z.infer<typeof configSchema>['NODE_ENV'];
  host: string;
  port: number;
  trustProxyHops: number;
  logLevel: z.infer<typeof configSchema>['LOG_LEVEL'];
  /** The origin of the web app, without a slash at the end. */
  appUrl: string;
  /** Holds the password. Never log or print it. */
  databaseUrl: string;
  /** Key for the hashes of verification codes. Never log or print it. */
  verificationCodeSecret: string;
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

function emailConfigOf(values: z.infer<typeof emailSchema>): EmailConfig {
  return {
    smtpHost: values.SMTP_HOST,
    smtpPort: values.SMTP_PORT,
    emailFrom: values.EMAIL_FROM,
  };
}

// Takes the environment as a parameter, not process.env directly, so tests can pass their own.
export function loadConfig(env: Env): Config {
  const values = parseEnvironment(configSchema, env);
  return {
    nodeEnv: values.NODE_ENV,
    host: values.HOST,
    port: values.PORT,
    trustProxyHops: values.TRUST_PROXY_HOPS,
    logLevel: values.LOG_LEVEL,
    appUrl: values.APP_URL,
    databaseUrl: values.DATABASE_URL,
    verificationCodeSecret: values.VERIFICATION_CODE_SECRET,
    ...emailConfigOf(values),
  };
}

// For the migration command, which needs the database and nothing else from the config.
export function loadDatabaseUrl(env: Env): string {
  return parseEnvironment(databaseSchema, env).DATABASE_URL;
}

// For the test email command.
export function loadEmailConfig(env: Env): EmailConfig {
  return emailConfigOf(parseEnvironment(emailSchema, env));
}
