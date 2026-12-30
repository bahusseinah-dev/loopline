/** What a reader sees as one letter can be several characters, for example with a vowel mark. */
export function firstLetter(name: string): string {
  const [first] = new Intl.Segmenter().segment(name);
  return first?.segment.toLocaleUpperCase() ?? '';
}
