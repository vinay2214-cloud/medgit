import { describe, expect, it } from 'vitest';
import { ROUTE_TEXTS, formatRoute, parseRoute, type Route } from '@core';

// Typed by hand from docs/MERGE_SEMANTICS.md section 2a, independently of src/core/normalise/route.ts.
const SECTION_2A_ROUTES: Record<Route, string[]> = {
  oral: ['oral', 'orally', 'po', 'by mouth'],
  sublingual: ['sublingual', 'sl'],
  inhaled: ['inhaled', 'inhalation', 'by inhalation', 'inh'],
  topical: ['topical', 'topically'],
  transdermal: ['transdermal'],
  eye: ['eye', 'ocular', 'ophthalmic'],
  rectal: ['rectal', 'pr'],
  intravenous: ['intravenous', 'iv'],
  intramuscular: ['intramuscular', 'im'],
  subcutaneous: ['subcutaneous', 'subcut', 'sc', 'sq'],
};
const ROWS = (Object.keys(SECTION_2A_ROUTES) as Route[]).flatMap((word) => SECTION_2A_ROUTES[word].map((text) => [word, text] as const));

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

describe('route-form-compare: route reader', () => {
  // Validates: route-form-compare 1.2
  it('ROUTE_TEXTS is exactly the section 2a table', () => {
    expect(ROUTE_TEXTS).toEqual(SECTION_2A_ROUTES);
  });

  // Validates: route-form-compare 1.2
  it.each(ROWS)('reads %s from the accepted text "%s" with no issue', (word, text) => {
    expect(parseRoute(text)).toEqual({ route: word });
  });

  // Validates: route-form-compare 1.8
  it.each(ROWS)('reads %s from case and separator variants of "%s"', (word, text) => {
    for (const v of variants(text)) expect(parseRoute(v), JSON.stringify(v)).toEqual({ route: word });
  });

  // Validates: route-form-compare 1.3
  it.each([[undefined], [''], ['   '], ['\t\n'], ['-'], ['...'], ['( )'], ['—']])('absent or blank route %j gives no route and no issue', (text) => {
    const r = parseRoute(text);
    expect(r).toEqual({});
    expect('route' in r).toBe(false);
  });

  // Validates: route-form-compare 1.4
  it.each([
    'p.o.',
    'per os',
    'mouth',
    'oral route',
    'orally po',
    'inhale',
    'nasal',
    'intrathecal',
    'i v',
    'sub cut',
    'tablet',
    'eyes',
    '1',
  ])('unreadable route "%s" gives no route and UNPARSED_ROUTE', (text) => {
    const r = parseRoute(text);
    expect(r).toEqual({ issue: 'UNPARSED_ROUTE' });
    expect('route' in r).toBe(false);
  });

  // Validates: route-form-compare 1.9
  it('does not throw for very long input, and reads only whole-text matches', () => {
    expect(parseRoute('x'.repeat(200_000))).toEqual({ issue: 'UNPARSED_ROUTE' });
    expect(parseRoute(`oral ${'a'.repeat(200_000)}`)).toEqual({ issue: 'UNPARSED_ROUTE' });
    expect(parseRoute(`${' -'.repeat(100_000)}BY MOUTH${'. '.repeat(100_000)}`)).toEqual({ route: 'oral' });
    expect(parseRoute('oral '.repeat(50_000))).toEqual({ issue: 'UNPARSED_ROUTE' });
  });

  // Validates: route-form-compare 1.4, 1.9
  it.each([
    ['перорально'],
    ['経口'],
    ['経口 oral'],
    ['oralé'],
    ['oràl'],
    ['\u0420\u041E'], // Cyrillic РО, looks like Latin PO
    ['\u041F\u041E'], // Cyrillic ПО
    ['\uFF30\uFF2F'], // fullwidth ＰＯ
  ])('a raw route %j with a foreign character is unreadable: no route and UNPARSED_ROUTE', (text) => {
    const r = parseRoute(text);
    expect(r).toEqual({ issue: 'UNPARSED_ROUTE' });
    expect('route' in r).toBe(false);
  });

  // Validates: route-form-compare 1.9
  it('a lone surrogate does not throw', () => {
    expect(() => parseRoute('\uDFFF')).not.toThrow();
    expect(() => parseRoute('\uDFFFpo\u0000')).not.toThrow();
    // A lone surrogate is category Cs, not L, M or N, so by contract it is a separator.
    expect(parseRoute('\uDFFF')).toEqual({});
    expect(parseRoute('\uDFFFpo\u0000')).toEqual({ route: 'oral' });
  });

  // Validates: route-form-compare 2.2
  it('formatRoute returns the word, or null when not stated', () => {
    for (const word of Object.keys(SECTION_2A_ROUTES) as Route[]) expect(formatRoute(word)).toBe(word);
    expect(formatRoute(undefined)).toBeNull();
  });
});
