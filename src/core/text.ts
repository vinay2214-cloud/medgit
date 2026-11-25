/**
 * String normalisation shared by the formulary index and the parsers.
 * Validates formulary-normaliser 2.1.
 */

/** Lower-case, replace every run of characters other than a-z and 0-9 with one space, trim. */
export function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * A foreign character is one in Unicode general category L (letter), M (mark) or N (number) other than
 * ASCII a-z, A-Z and 0-9 (docs/MERGE_SEMANTICS.md section 2a). No `g` flag, so `test` keeps no state.
 * With the `u` flag a lone surrogate is a code point of category Cs: it never matches and never throws.
 */
const FOREIGN_CHAR = /(?![A-Za-z0-9])[\p{L}\p{M}\p{N}]/u;

/**
 * True when the raw text contains a foreign character. Check the raw text, before any case change:
 * toLowerCase() can turn a foreign letter into ASCII (KELVIN SIGN U+212A becomes "k").
 * Validates: route-form-compare 1.2, 1.4.
 */
export function hasForeignChar(s: string): boolean {
  return FOREIGN_CHAR.test(s);
}

/** Tokens of the normalised text; never contains empty strings. */
export function tokens(s: string): string[] {
  const n = norm(s);
  return n === '' ? [] : n.split(' ');
}

/**
 * Index of a closed vocabulary: accepted text to its word, for whole-text lookup after norm().
 * Built once at module load. Throws (a programmer error) if an accepted text is blank, is not already in
 * norm() form, or is listed more than once, so a table edit can never make one text read as two words.
 * Validates: route-form-compare 1.2.
 */
export function vocabularyIndex<W extends string>(name: string, table: Readonly<Record<W, readonly string[]>>): ReadonlyMap<string, W> {
  const index = new Map<string, W>();
  for (const word of Object.keys(table) as W[]) {
    for (const text of table[word]) {
      if (text === '' || norm(text) !== text) throw new Error(`${name}: accepted text "${text}" for ${word} is not in norm() form`);
      const other = index.get(text);
      if (other !== undefined) throw new Error(`${name}: accepted text "${text}" is listed for both ${other} and ${word}`);
      index.set(text, word);
    }
  }
  return index;
}

/** Plain UTF-16 code unit comparison. Never localeCompare, so results are identical everywhere. */
export function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
