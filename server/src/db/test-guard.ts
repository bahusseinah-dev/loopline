// Strict on purpose: the name is also put into CREATE DATABASE, which takes no parameters.
const TEST_NAME = /^[a-z0-9_]+_test$/;

export class NotATestDatabaseError extends Error {
  override name = 'NotATestDatabaseError';
}

/** Reads the database name from a URL and refuses anything that is not a test database. */
export function testDatabaseName(url: string): string {
  const name = URL.canParse(url) ? new URL(url).pathname.slice(1) : '';
  if (!TEST_NAME.test(name)) {
    // The URL is not quoted: it holds a password.
    throw new NotATestDatabaseError(
      'Tests refuse to run: the database name in TEST_DATABASE_URL must end in "_test".',
    );
  }
  return name;
}

/** The same check on what the server says we are connected to, just before writing. */
export function assertConnectedToTestDatabase(name: string | undefined): void {
  if (name === undefined || !TEST_NAME.test(name)) {
    throw new NotATestDatabaseError(
      'Tests refuse to run: this connection is not on a database whose name ends in "_test".',
    );
  }
}
