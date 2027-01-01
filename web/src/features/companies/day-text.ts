/** A day for a list, such as "12 Nov 2026", in the reader's own time zone. */
export function dayText(date: string, language: string): string {
  // The Arabic names of the months in Syria, with the digits of the rest of the app.
  const locale = language === 'ar' ? 'ar-SY-u-nu-latn' : 'en-GB';
  // Not `dateStyle`, which writes the Arabic month as a number.
  const format = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return format.format(new Date(date));
}
