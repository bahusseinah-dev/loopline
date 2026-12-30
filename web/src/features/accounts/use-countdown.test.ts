import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCountdown } from './use-countdown.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const pass = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

describe('useCountdown', () => {
  it('counts every second down to 0, and then stops its timer', () => {
    const start = Date.now();
    const { result } = renderHook(() => useCountdown(start, 3));
    const seen = [result.current];
    for (let n = 0; n < 4; n += 1) {
      pass(1_000);
      seen.push(result.current);
    }
    expect(seen).toEqual([3, 2, 1, 0, 0]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('is right as soon as the user comes back, although no timer ran', () => {
    const start = Date.now();
    const { result } = renderHook(() => useCountdown(start, 60));
    // The clock goes on, but the timers do not: a tab in the background, or a sleeping computer.
    vi.setSystemTime(start + 45_000);
    expect(result.current).toBe(60);
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(result.current).toBe(15);
  });

  it('is right at the next tick after a sleep, when the page was visible all the time', () => {
    const start = Date.now();
    const { result } = renderHook(() => useCountdown(start, 60));
    vi.setSystemTime(start + 600_000);
    pass(1_000);
    expect(result.current).toBe(0);
  });

  it('starts again, and never shows more than the new number', () => {
    const start = Date.now();
    const { result, rerender } = renderHook(
      ({ at, seconds }: { at: number; seconds: number }) => useCountdown(at, seconds),
      { initialProps: { at: start, seconds: 2 } },
    );
    pass(2_000);
    expect(result.current).toBe(0);
    pass(30_000);
    rerender({ at: Date.now(), seconds: 60 });
    expect(result.current).toBe(60);
    pass(1_000);
    expect(result.current).toBe(59);
  });
});
