import { useEffect, useState } from 'react';

function secondsLeft(startedAt: number, seconds: number, now: number): number {
  const left = Math.ceil((startedAt + seconds * 1_000 - now) / 1_000);
  // Never more than the start: `now` can be a little older than a countdown that just began.
  return Math.min(seconds, Math.max(0, left));
}

/**
 * The seconds that are left of `seconds`, counted from the time `startedAt`. It reads the clock
 * and does not count its own ticks: the browser slows timers down in a tab in the background, and
 * stops them while the computer sleeps.
 */
export function useCountdown(startedAt: number, seconds: number): number {
  const [now, setNow] = useState(Date.now);
  const left = secondsLeft(startedAt, seconds, now);
  const running = left > 0;

  useEffect(() => {
    if (!running) return;
    const update = () => {
      setNow(Date.now());
    };
    const timer = setInterval(update, 1_000);
    // Right at once when the user comes back, and not at the next tick.
    document.addEventListener('visibilitychange', update);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [running, startedAt]);

  return left;
}
