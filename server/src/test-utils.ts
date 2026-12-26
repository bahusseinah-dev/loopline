import { Writable } from 'node:stream';
import type { Logger } from 'pino';
import { createLogger } from './logger.ts';

// A logger that writes into memory, so a test can read exactly what would have been logged.
export function createMemoryLogger(): { logger: Logger; lines: () => Record<string, unknown>[] } {
  const chunks: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      chunks.push(chunk.toString());
      callback();
    },
  });

  return {
    logger: createLogger({ level: 'trace', destination }),
    lines: () =>
      chunks
        .join('')
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}
