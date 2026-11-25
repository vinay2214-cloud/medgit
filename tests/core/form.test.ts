import { describe, expect, it } from 'vitest';
import { FORM_TEXTS, formatForm, hasForeignChar, parseForm, vocabularyIndex, type DoseForm } from '@core';

// Typed by hand from docs/MERGE_SEMANTICS.md section 2a, independently of src/core/normalise/form.ts.
const SECTION_2A_FORMS: Record<DoseForm, string[]> = {
  tablet: ['tablet', 'tablets', 'tab', 'tabs'],
  capsule: ['capsule', 'capsules', 'cap', 'caps'],
  inhaler: ['inhaler', 'inhalers', 'puffer', 'mdi', 'metered dose inhaler'],
  injection: ['injection', 'inj'],
  syrup: ['syrup'],
  'oral-solution': ['oral solution', 'solution'],
  'oral-suspension': ['oral suspension', 'suspension'],
  cream: ['cream'],
  ointment: ['ointment', 'oint'],
  'eye-drops': ['eye drops', 'eye drop'],
  patch: ['patch', 'patches'],
};
const ROWS = (Object.keys(SECTION_2A_FORMS) as DoseForm[]).flatMap((word) => SECTION_2A_FORMS[word].map((text) => [word, text] as const));

/** Case and separator variants of an accepted text: tokens kept, separators and letter case changed. */
function variants(text: string): string[] {
  const t = text.split(' ');
  return [
    text.toUpperCase(),
    t.map((w) => (w[0] ?? '').toUpperCase() + w.slice(1)).join(' '),
    t.join('  -  '),
    t.join('_'),
    t.join('.').toUpperCase(),
    `  (${t.join('/')}).  `,
    `\t${t.join('\n')}\t`,
    // non-ASCII separators (categories Pd, Po, So): not letters, marks or numbers (amended 1.8)
    `\u{1F48A}${t.join(' \u2014 ')}\u00B7`,
  ];
}

describe('route-form-compare: form reader', () => {
  // Validates: route-form-compare 1.2
  it('FORM_TEXTS is exactly the section 2a table', () => {
    expect(FORM_TEXTS).toEqual(SECTION_2A_FORMS);
  });

  // Validates: route-form-compare 1.2
  it.each(ROWS)('reads %s from the accepted text "%s" with no issue', (word, text) => {
    expect(parseForm(text)).toEqual({ form: word });
  });

  // Validates: route-form-compare 1.8
  it.each(ROWS)('reads %s from case and separator variants of "%s"', (word, text) => {
    for (const v of variants(text)) expect(parseForm(v), JSON.stringify(v)).toEqual({ form: word });
  });

  // Validates: route-form-compare 1.3
  it.each([[undefined], [''], ['   '], ['\t\n'], ['-'], ['...'], ['( )'], ['—']])('absent or blank form %j gives no form and no issue', (text) => {
    const r = parseForm(text);
    expect(r).toEqual({});
    expect('form' in r).toBe(false);
  });

  // Validates: route-form-compare 1.4
  it.each([
    'effervescent',
    'tablet capsule',
    'tablets x',
    'film coated tablet',
    'tabletx',
    't a b',
    'solution oral',
    'drops',
    'eye',
    'mdi inhaler',
    'oral',
    '500 mg',
    '0',
  ])('unreadable form "%s" gives no form and UNPARSED_FORM', (text) => {
    const r = parseForm(text);
    expect(r).toEqual({ issue: 'UNPARSED_FORM' });
    expect('form' in r).toBe(false);
  });

  // Validates: route-form-compare 1.9
  it('does not throw for very long input, and reads only whole-text matches', () => {
    expect(parseForm('x'.repeat(200_000))).toEqual({ issue: 'UNPARSED_FORM' });
    expect(parseForm(`tablet ${'a'.repeat(200_000)}`)).toEqual({ issue: 'UNPARSED_FORM' });
    expect(parseForm(`${' -'.repeat(100_000)}TABLET${'. '.repeat(100_000)}`)).toEqual({ form: 'tablet' });
    expect(parseForm('tablet '.repeat(50_000))).toEqual({ issue: 'UNPARSED_FORM' });
  });

  // Validates: route-form-compare 1.4, 1.9
  it.each([
    ['таблетка'],
    ['錠剤'],
    ['таблетка tablet'],
    ['не tablet'],
    ['comprimé'],
    ['cápsula'],
    ['tablét'],
    ['tablet\u0301'], // combining acute accent (category Mn) after an accepted text
    ['\uFF34\uFF21\uFF22'], // fullwidth ＴＡＢ
  ])('a raw form %j with a foreign character is unreadable: no form and UNPARSED_FORM', (text) => {
    const r = parseForm(text);
    expect(r).toEqual({ issue: 'UNPARSED_FORM' });
    expect('form' in r).toBe(false);
  });

  // Validates: route-form-compare 1.3, 1.9
  it('a form with no letter, mark or number of any script is blank; a lone surrogate does not throw', () => {
    expect(parseForm('💊')).toEqual({});
    expect(() => parseForm('\uD800')).not.toThrow();
    expect(() => parseForm('\uD800tab\u0000')).not.toThrow();
    // A lone surrogate is category Cs, not L, M or N, so by contract it is a separator.
    expect(parseForm('\uD800')).toEqual({});
    expect(parseForm('\uD800tab\u0000')).toEqual({ form: 'tablet' });
  });

  // Validates: route-form-compare 1.4
  it('the foreign-character check sees the raw text, before any case change', () => {
    // KELVIN SIGN lower-cases to ASCII "k"; DOTTED CAPITAL I lower-cases to "i" plus a combining dot.
    expect(hasForeignChar('\u212A')).toBe(true);
    expect(hasForeignChar('\u0130')).toBe(true);
    expect(hasForeignChar('Tab 500mg (PO) \u2014 \u{1F48A}')).toBe(false);
    expect(hasForeignChar('\uD800')).toBe(false);
  });

  // Validates: route-form-compare 2.2
  it('formatForm returns the word, or null when not stated', () => {
    for (const word of Object.keys(SECTION_2A_FORMS) as DoseForm[]) expect(formatForm(word)).toBe(word);
    expect(formatForm(undefined)).toBeNull();
  });

  // Validates: route-form-compare 1.2
  it('the load-time check rejects a text listed under two words, a blank text and a text not in norm() form', () => {
    expect(() => vocabularyIndex('T', { a: ['x', 'y'], b: ['y'] })).toThrow('"y" is listed for both a and b');
    expect(() => vocabularyIndex('T', { a: ['x', 'x'] })).toThrow('"x" is listed for both a and a');
    expect(() => vocabularyIndex('T', { a: [''] })).toThrow('not in norm() form');
    expect(() => vocabularyIndex('T', { a: ['Tab'] })).toThrow('not in norm() form');
    expect(() => vocabularyIndex('T', { a: ['eye-drops'] })).toThrow('not in norm() form');
    expect([...vocabularyIndex('T', { a: ['x'], b: ['y z'] })]).toEqual([['x', 'a'], ['y z', 'b']]);
  });
});
