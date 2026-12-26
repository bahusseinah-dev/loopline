import { isLocale } from '@loopline/shared';
import { describe, expect, it } from 'vitest';
import { findLocaleProblems, type LocaleFiles, type Texts } from './find-locale-problems.ts';
import { resources } from './resources.ts';

// Reads every file in the folder, so a new one is checked without being listed here.
function readLocaleFiles(): LocaleFiles {
  const modules = import.meta.glob<Texts>('../locales/*/*.json', {
    eager: true,
    import: 'default',
  });
  const files: LocaleFiles = { ar: {}, en: {} };
  for (const [path, texts] of Object.entries(modules)) {
    const [, locale = '', namespace = ''] = /([^/]+)\/([^/]+)\.json$/.exec(path) ?? [];
    if (!isLocale(locale)) throw new Error(`Unknown language folder: ${path}`);
    files[locale][namespace] = texts;
  }
  return files;
}

describe('translation files', () => {
  it('have the same texts in Arabic and English', () => {
    expect(findLocaleProblems(readLocaleFiles())).toEqual([]);
  });

  it('are all registered in resources.ts', () => {
    expect(resources).toEqual(readLocaleFiles());
  });
});

describe('findLocaleProblems', () => {
  const check = (ar: Texts, en: Texts) => findLocaleProblems({ ar: { x: ar }, en: { x: en } });

  it('reports a key that exists in one language only, in either direction', () => {
    expect(check({ a: 'أ' }, { a: 'A', b: { c: 'C' } })).toEqual(['ar/x.json: "b.c" is missing']);
    expect(check({ a: 'أ', b: 'ب' }, { a: 'A' })).toEqual(['en/x.json: "b" is missing']);
  });

  it('reports a file that exists in one language only', () => {
    expect(findLocaleProblems({ ar: {}, en: { x: { a: 'A' } } })).toEqual([
      'ar/x.json: "a" is missing',
    ]);
  });

  it('reports empty texts and different variables', () => {
    expect(check({ a: ' ' }, { a: 'A' })).toEqual(['ar/x.json: "a" is empty']);
    expect(check({ a: 'أهلًا' }, { a: 'Hi {{name}}' })).toEqual([
      'ar/x.json: "a" does not use {{name}}',
    ]);
  });

  it('expects each language to have its own plural forms', () => {
    const en = { task_one: '{{count}} task', task_other: '{{count}} tasks' };
    const ar = {
      task_zero: 'لا مهام',
      task_one: 'مهمة واحدة',
      task_two: 'مهمتان',
      task_few: '{{count}} مهام',
      task_many: '{{count}} مهمة',
      task_other: '{{count}} مهمة',
    };
    expect(check(ar, en)).toEqual([]);

    const incomplete: Texts = { ...ar };
    delete incomplete.task_few;
    expect(check(incomplete, en)).toEqual(['ar/x.json: "task (plural)" needs few']);
  });
});
