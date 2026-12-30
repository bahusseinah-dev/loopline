import { createHash } from 'node:crypto';
import { AppError } from '../../errors.ts';

export type AttemptLimit = { max: number; windowMs: number };

export type AttemptCounter = {
  /**
   * Counts one try for `key` before its result is known, so tries at the same moment cannot pass
   * the limit together. Returns a function that gives the place back, for a try that was right.
   * Throws TOO_MANY_ATTEMPTS when there is no place left.
   */
  take: (key: string) => () => void;
  /** How many keys are remembered now. */
  size: () => number;
};

type Window = { count: number; endsAt: number };

/** At about 200 bytes each, this many keys are some 20 MB. */
const MAX_KEYS = 100_000;

/**
 * Counts in memory, so a restart begins at zero (D144). The window opens with the first try, and
 * a refused try does not make it longer.
 */
export function createAttemptCounter(
  { max, windowMs }: AttemptLimit,
  { now, maxKeys = MAX_KEYS }: { now: () => Date; maxKeys?: number },
): AttemptCounter {
  // A Map keeps the order in which keys were added, and all windows are equally long. The first
  // key is therefore always the one whose window ends first.
  const windows = new Map<string, Window>();

  /** Anybody can send new emails without end, so the finished windows have to go. */
  function forgetFinished(time: number): void {
    for (const [key, { endsAt }] of windows) {
      if (endsAt > time) return;
      windows.delete(key);
    }
  }

  return {
    take: (name) => {
      // Every key is equally small, and the memory holds no email addresses.
      const key = createHash('sha256').update(name).digest('base64url');
      const time = now().getTime();
      forgetFinished(time);

      let window = windows.get(key);
      // The second check is for a computer clock that was set back: a finished window can then
      // stand behind one that is still open.
      if (window === undefined || window.endsAt <= time) {
        windows.delete(key);
        // Full: the oldest one goes. Refusing new keys instead would lock everybody out.
        const [oldest] = windows.keys();
        if (windows.size >= maxKeys && oldest !== undefined) windows.delete(oldest);
        window = { count: 0, endsAt: time + windowMs };
        windows.set(key, window);
      }
      if (window.count >= max) {
        const retryAfterSeconds = Math.ceil((window.endsAt - time) / 1_000);
        throw new AppError('TOO_MANY_ATTEMPTS', { retryAfterSeconds });
      }

      const taken = window;
      taken.count += 1;
      let givenBack = false;
      return () => {
        if (givenBack) return;
        givenBack = true;
        taken.count -= 1;
        // The key may have a newer window by now, which is not ours to remove.
        if (taken.count === 0 && windows.get(key) === taken) windows.delete(key);
      };
    },
    size: () => windows.size,
  };
}
