import { SUPPORTED_LOCALES } from '@loopline/shared';
import { describe, expect, it } from 'vitest';

// Reads every file in the folders, so a new one is checked without being listed here.
const files = import.meta.glob<string>('./*/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
});
const names = [...new Set(Object.keys(files).map((path) => path.split('/')[2] ?? ''))];

/** The shape of a file without its words: 'h1', 'h2', '1.' (a step) and '-' (a point). */
function outline(text: string): string[] {
  return text.split('\n').flatMap((line) => {
    const [, mark] = /^(#+|\d+\.|-) \S/.exec(line) ?? [];
    if (mark === undefined) return [];
    return [mark.startsWith('#') ? `h${String(mark.length)}` : mark];
  });
}

describe('guide files', () => {
  it('has a file about every feature that exists', () => {
    const features = [
      'sign-up',
      'sign-in',
      'sign-out',
      'password-reset',
      'change-password',
      'profile',
      'company',
      'invitation',
      'invite',
      'members',
    ].map((name) => `${name}.md`);
    expect(names).toEqual(expect.arrayContaining(features));
  });

  it.each(names)('%s exists in every language, with the same sections and points', (name) => {
    const [first, ...others] = SUPPORTED_LOCALES.map((locale) =>
      outline(files[`./${locale}/${name}`] ?? ''),
    );
    expect(first?.[0]).toBe('h1');
    for (const other of others) expect(other).toEqual(first);
  });
});
