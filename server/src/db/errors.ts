import { DrizzleQueryError } from 'drizzle-orm/errors';
import { DatabaseError } from 'pg';

// PostgreSQL error classes (first two characters of the code) whose message only names things:
// tables, columns, constraints. Others can quote a value, for example 22P02
// 'invalid input syntax for type uuid: "..."'.
const SAFE_MESSAGE_CLASSES = new Set(['23', '40', '42', '53', '55', '57']);

/** A short machine reason, such as 'ECONNREFUSED' or '57P03'. Never a message. */
export function databaseErrorReason(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^[A-Z0-9_]+$/.test(code) ? code : 'UNKNOWN';
}

// A stack starts with the message, so the message has to be cut out of it as well.
function withSafeMessage(original: Error, message: string): Error {
  const copy = new Error(message);
  const stack = original.stack ?? '';
  const at = stack.indexOf(original.message);
  const frames = at === -1 ? '' : stack.slice(at + original.message.length);
  copy.stack = `${original.name}: ${message}${frames}`;
  return copy;
}

function safeDatabaseError(error: DatabaseError): Error {
  const code = error.code ?? 'unknown';
  const message = SAFE_MESSAGE_CLASSES.has(code.slice(0, 2)) ? error.message : 'message hidden';
  // A list of what to keep, not of what to remove, so a field we did not think of stays out.
  // `sqlState` and not `code`, because the logger hides every key named `code`.
  return Object.assign(withSafeMessage(error, `PostgreSQL ${code}: ${message}`), {
    sqlState: code,
    severity: error.severity,
    schema: error.schema,
    table: error.table,
    column: error.column,
    constraint: error.constraint,
  });
}

/**
 * Database errors carry user data: Drizzle writes the query parameters into its message, and
 * PostgreSQL writes the row's values into `detail`. Returns a copy without them, following
 * `cause`. Any other error comes back unchanged.
 */
export function withoutDatabaseValues(error: unknown, depth = 0): unknown {
  // The limit protects against an error that is its own cause.
  if (!(error instanceof Error) || depth > 10) return error;
  if (error instanceof DatabaseError) return safeDatabaseError(error);

  const cause = withoutDatabaseValues(error.cause, depth + 1);

  if (error instanceof DrizzleQueryError) {
    // The query text only has placeholders ($1, $2) where the values go.
    const copy = withSafeMessage(error, `Failed query: ${error.query}`);
    // The cause holds the useful fields (sqlState, constraint), so lift them to the top.
    if (cause instanceof Error) Object.assign(copy, cause);
    copy.cause = cause;
    return copy;
  }

  if (cause === error.cause) return error;
  const copy = withSafeMessage(error, error.message);
  copy.name = error.name;
  return Object.assign(copy, error, { cause });
}
