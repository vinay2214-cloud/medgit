/**
 * The limits note and the route-form-compare strings: fixed text, taken from copy.ts, and free of banned words.
 * Expected strings typed by hand from docs/UX_SPEC.md section 8.1.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { copy } from '@ui/copy';

const LIMITS = 'Compares strength, frequency, status, dosage form and route, as written in each list. Form and route are not read from medicine names. Nothing else is checked.';

// .kiro/steering/clinical-safety.md language rules, plus the claims submission-polish 1.3 rules out.
const BANNED = [/\brecommended\b/i, /\bshould take\b/i, /\bsafe\b/i, /\bunsafe\b/i, /\binteract(s|ion|ions)?\b/i, /\beffective\b/i, /\befficacy\b/i, /\breduces? (errors|harm)\b/i];

const NEW_STRINGS: string[] = [
  copy.notice.limits,
  copy.kind.FORM,
  copy.kind.ROUTE,
  copy.kindConflict.FORM,
  copy.kindConflict.ROUTE,
  copy.cell.notStated,
  copy.strip.chooseForm,
  copy.strip.chooseRoute,
  ...Object.values(copy.issue),
  ...Object.values(copy.form),
  ...Object.values(copy.route),
];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    if (n.startsWith('._')) return [];
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}

describe('route-form-compare and submission-polish: copy', () => {
  // Validates: route-form-compare 6.5, submission-polish 1.1
  it('the limits note is the copy-deck text: what is compared, that names are not read, and that nothing else is checked', () => {
    expect(copy.notice.limits).toBe(LIMITS);
  });

  // Validates: route-form-compare 6.6, submission-polish 1.2
  it('the limits note and the select placeholders appear in src/ui only in copy.ts', () => {
    const literals = [LIMITS, 'Choose a form', 'Choose a route', 'Not stated'];
    // comments may quote the copy; code may not
    const code = (f: string) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    const hits = files('src/ui')
      .filter((f) => !f.endsWith(join('src', 'ui', 'copy.ts')))
      .flatMap((f) => literals.filter((l) => code(f).includes(l)).map((l) => `${f}: ${l}`));
    expect(hits).toEqual([]);
    // the scan can fail: a component with the literal in code is caught
    expect(code('src/ui/copy.ts').includes(LIMITS)).toBe(true);
  });

  // Validates: route-form-compare 6.6
  it('the new strings match the copy deck', () => {
    expect([copy.strip.chooseForm, copy.strip.chooseRoute, copy.cell.notStated, copy.kind.FORM, copy.kind.ROUTE, copy.kindConflict.FORM, copy.kindConflict.ROUTE]).toEqual([
      'Choose a form',
      'Choose a route',
      'Not stated',
      'Form',
      'Route',
      'Form conflict',
      'Route conflict',
    ]);
  });

  // Validates: route-form-compare 6.6, submission-polish 1.3
  it('no new string contains dosing advice, interaction or efficacy claims, or a banned word', () => {
    const found = NEW_STRINGS.flatMap((s) => BANNED.filter((re) => re.test(s)).map((re) => `${re.source}: ${s}`));
    expect(found).toEqual([]);
    // the scan can fail: a banned phrase is caught
    expect(BANNED.some((re) => re.test('This is the recommended form.'))).toBe(true);
  });
});
