import { expect, it } from 'vitest';
import { AppError } from '../../errors.ts';
import { createAttemptCounter } from './attempt-counter.ts';

const WINDOW = 10_000;

function setUp({ max = 2, maxKeys }: { max?: number; maxKeys?: number } = {}) {
  let time = 1_000_000;
  const counter = createAttemptCounter(
    { max, windowMs: WINDOW },
    { now: () => new Date(time), ...(maxKeys === undefined ? {} : { maxKeys }) },
  );
  /** 'ok', or the seconds to wait. */
  const attempt = (key: string): unknown => {
    try {
      counter.take(key);
      return 'ok';
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== 'TOO_MANY_ATTEMPTS') throw error;
      return error.details.retryAfterSeconds;
    }
  };
  return { counter, attempt, advance: (ms: number) => (time += ms) };
}

it('counts each key alone, and starts again when the window ends', () => {
  const { attempt, advance } = setUp();
  expect([attempt('a'), attempt('a'), attempt('a'), attempt('b')]).toEqual(['ok', 'ok', 10, 'ok']);
  advance(WINDOW - 1);
  expect(attempt('a')).toBe(1);
  advance(1);
  expect([attempt('a'), attempt('a'), attempt('a')]).toEqual(['ok', 'ok', 10]);
});

it('gives a place back once, and never one of a newer window', () => {
  const { counter, attempt, advance } = setUp();
  const giveBack = counter.take('a');
  attempt('a');
  giveBack();
  giveBack();
  expect([attempt('a'), attempt('a')]).toEqual(['ok', 10]);

  const late = counter.take('b');
  advance(WINDOW);
  attempt('b');
  late();
  expect([attempt('b'), attempt('b')]).toEqual(['ok', 10]);
});

it('forgets a key whose tries were all given back', () => {
  const { counter } = setUp();
  counter.take('a')();
  expect(counter.size()).toBe(0);
});

it('forgets finished windows, however many different keys came', () => {
  const { counter, attempt, advance } = setUp();
  for (let n = 0; n < 1_000; n += 1) {
    attempt(`person${String(n)}@example.com`);
    advance(WINDOW / 100);
  }
  expect(counter.size()).toBe(100);
  advance(WINDOW);
  attempt('one more');
  expect(counter.size()).toBe(1);
});

it('never remembers more keys than its maximum, and drops the oldest first', () => {
  const { counter, attempt } = setUp({ max: 1, maxKeys: 3 });
  for (const key of ['a', 'b', 'c', 'd', 'e']) expect(attempt(key)).toBe('ok');
  expect(counter.size()).toBe(3);
  expect([attempt('c'), attempt('d'), attempt('e')]).toEqual([10, 10, 10]);
  expect(attempt('a')).toBe('ok');
});

it('starts again on time after the computer clock was set back', () => {
  const { attempt, advance } = setUp({ max: 1 });
  attempt('a');
  advance(-5_000);
  attempt('b');
  advance(WINDOW);
  expect([attempt('b'), attempt('a')]).toEqual(['ok', 5]);
});
