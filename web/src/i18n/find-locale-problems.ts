import type { Locale } from '@loopline/shared';

// Used by locales.test.ts only.

export type Texts = { [key: string]: string | Texts };
export type LocaleFiles = Record<Locale, Record<string, Texts>>;

type Entry = { variables: Set<string>; pluralForms: Set<string>; ordinal: boolean };

const PLURAL_KEY = /^(.+?)(_ordinal)?_(zero|one|two|few|many|other)$/;

function flatten(texts: Texts, prefix = ''): [key: string, text: string][] {
  return Object.entries(texts).flatMap(([key, value]) =>
    typeof value === 'string'
      ? [[prefix + key, value] as [string, string]]
      : flatten(value, `${prefix}${key}.`),
  );
}

// Puts the plural forms of one text (task_one, task_few, task_other) together under one key,
// because Arabic has six forms and English two: compared one by one they would never match.
function readEntries(texts: Texts): Map<string, Entry> {
  const flat = flatten(texts);
  const keys = new Set(flat.map(([key]) => key));
  const entries = new Map<string, Entry>();

  for (const [key, text] of flat) {
    const [, base = '', ordinal = '', form = ''] = PLURAL_KEY.exec(key) ?? [];
    // i18next always needs the _other form. Without it, the key only looks like a plural.
    const isPlural = keys.has(`${base}${ordinal}_other`);
    const name = isPlural ? `${base}${ordinal} (plural)` : key;

    const entry = entries.get(name) ?? {
      variables: new Set(),
      pluralForms: new Set(),
      ordinal: isPlural && ordinal !== '',
    };
    if (isPlural) entry.pluralForms.add(form);
    for (const [, variable = ''] of text.matchAll(/{{-?\s*([^},\s]+)/g)) {
      entry.variables.add(variable);
    }
    entries.set(name, entry);
  }
  return entries;
}

function missingPluralForms(locale: Locale, entry: Entry): string[] {
  if (entry.pluralForms.size === 0) return [];
  const rules = new Intl.PluralRules(locale, { type: entry.ordinal ? 'ordinal' : 'cardinal' });
  return rules.resolvedOptions().pluralCategories.filter((form) => !entry.pluralForms.has(form));
}

function findProblemsIn(
  locale: Locale,
  files: Record<string, Texts>,
  other: Record<string, Texts>,
): string[] {
  const problems: string[] = [];

  for (const namespace of new Set([...Object.keys(files), ...Object.keys(other)])) {
    const texts = files[namespace] ?? {};
    const entries = readEntries(texts);
    const where = `${locale}/${namespace}.json`;

    for (const [key, text] of flatten(texts)) {
      if (text.trim() === '') problems.push(`${where}: "${key}" is empty`);
    }
    for (const [key, entry] of entries) {
      const forms = missingPluralForms(locale, entry);
      if (forms.length > 0) problems.push(`${where}: "${key}" needs ${forms.join(', ')}`);
    }
    for (const [key, otherEntry] of readEntries(other[namespace] ?? {})) {
      const entry = entries.get(key);
      if (!entry) {
        problems.push(`${where}: "${key}" is missing`);
        continue;
      }
      for (const variable of otherEntry.variables) {
        if (!entry.variables.has(variable)) {
          problems.push(`${where}: "${key}" does not use {{${variable}}}`);
        }
      }
    }
  }
  return problems;
}

export function findLocaleProblems(files: LocaleFiles): string[] {
  return [...findProblemsIn('ar', files.ar, files.en), ...findProblemsIn('en', files.en, files.ar)];
}
