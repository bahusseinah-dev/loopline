// For text that a user wrote. Everything else in our emails is our own text.

const HTML_CHARACTERS: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Shows the text as it is, inside an element and inside a quoted attribute. */
export function escapeHtml(text: string): string {
  return text.replaceAll(/[&<>"']/g, (character) => HTML_CHARACTERS[character] ?? '');
}

// Line breaks, also the two of Unicode, and every other control character.
const BREAKS = /[\p{Cc}\u2028\u2029]+/gu;
// They turn the direction of what follows, so a name could rewrite the words after it.
const DIRECTION = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/**
 * A name on one line that cannot change the text around it: for the subject, the sender, and a
 * sentence. The rules for names refuse line breaks already. This is the second lock.
 */
export function oneLine(text: string): string {
  return text.replaceAll(BREAKS, ' ').replaceAll(DIRECTION, '').trim();
}

/** In plain text: keeps the direction of a name apart from the sentence, as `dir="auto"` in HTML. */
export function isolate(text: string): string {
  return `\u2068${text}\u2069`;
}
