import type { IncomingMessage, ServerResponse } from 'node:http';
import { pino, stdSerializers, type DestinationStream, type Level, type Logger } from 'pino';
import { withoutDatabaseValues } from './db/errors.ts';

export const REDACTED = '[Redacted]';

// A key is compared after lowercasing and removing '-' and '_', so 'Set-Cookie', 'new_password'
// and 'resetToken' are all caught. Substrings catch variants; 'code' must match exactly so that
// keys like 'statusCode' stay readable.
const SENSITIVE_PARTS = [
  'password',
  'passwd',
  'secret',
  'token',
  'cookie',
  'authorization',
  'apikey',
];
const SENSITIVE_EXACT = new Set(['code', 'otp', 'verificationcode', 'sessionid']);

export function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[-_]/g, '');
  return (
    SENSITIVE_EXACT.has(normalized) || SENSITIVE_PARTS.some((part) => normalized.includes(part))
  );
}

// pino's own `redact` option only hides the exact paths it is given, so a password nested one
// level deeper than expected would leak. This walks the whole value instead. It runs on parsed
// JSON (see createLogger), so it only ever meets plain objects, arrays and primitives.
export function redactDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => redactDeep(item));
  if (typeof value !== 'object' || value === null) return value;

  const copy: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    copy[key] = isSensitiveKey(key) ? REDACTED : redactDeep(item);
  }
  return copy;
}

type LoggedRequest = IncomingMessage & { id?: unknown; originalUrl?: string };

// Only what we need to follow a request. No headers (cookies) and no body (passwords, codes).
// The query string is dropped too, because a token can travel in a URL.
export const serializers = {
  req: (req: LoggedRequest) => ({
    id: req.id,
    method: req.method,
    path: (req.originalUrl ?? req.url ?? '').split('?')[0],
  }),
  res: (res: ServerResponse) => ({ statusCode: res.statusCode }),
  err: (error: Error) => stdSerializers.err(withoutDatabaseValues(error) as Error),
};

export function createLogger(options: {
  level: Level | 'silent';
  destination?: DestinationStream;
}): Logger {
  return pino(
    {
      level: options.level,
      serializers,
      hooks: {
        // Runs on each finished JSON line just before it is written. Hiding here, and not in
        // pino's formatters, also covers child logger bindings and serialized errors, which
        // formatters do not see. Parsing every line costs a little; this app's log volume is small.
        streamWrite: (line) => `${JSON.stringify(redactDeep(JSON.parse(line)))}\n`,
      },
    },
    options.destination ?? pino.destination(1),
  );
}
