const CODE_LENGTH = 6;

/**
 * Turns what was typed or pasted into the digits the server expects. Arabic keyboards write
 * ٤٨٢٩١٥ or ۴۸۲۹۱۵, and copying from an email can bring spaces and other characters.
 */
export function normalizeCode(text: string): string {
  return (
    text
      // In Unicode the ten digits of a script follow each other, so the distance is the value.
      .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
      .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
      .replace(/[^0-9]/g, '')
      .slice(0, CODE_LENGTH)
  );
}
