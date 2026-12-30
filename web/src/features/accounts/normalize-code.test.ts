import { describe, expect, it } from 'vitest';
import { normalizeCode } from './normalize-code.ts';

describe('normalizeCode', () => {
  it.each([
    ['482915', '482915'],
    ['٤٨٢٩١٥', '482915'],
    ['۴۸۲۹۱۵', '482915'],
    ['٠١٢٣٤٥٦٧٨٩', '012345'],
    [' 482 915\n', '482915'],
    ['Code: 482-915', '482915'],
    ['4829157', '482915'],
    ['abc', ''],
  ])('%j becomes %j', (text, code) => {
    expect(normalizeCode(text)).toBe(code);
  });
});
