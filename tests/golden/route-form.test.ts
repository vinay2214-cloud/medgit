import { describe, expect, it } from 'vitest';
import routeForm from '../../data/scenarios/route-form.json';
import { compareCodeUnits, formatEntry, formatFormRoute, normaliseSourceList, type RawSourceList } from '@core';
import { formulary } from '../helpers/data';

// The route-form fixture's expected block was typed by hand from docs/MERGE_SEMANTICS.md section 8a.
interface RouteFormScenario {
  sources: RawSourceList[];
  expected: {
    normalised: Record<string, Record<string, string>>;
    formRoute: Record<string, Record<string, string>>;
    issues: Record<string, string[]>;
  };
}
const sc = routeForm as unknown as RouteFormScenario;
const normalisedLists = sc.sources.map((s) => ({ id: s.id, ...normaliseSourceList(s, formulary) }));

describe('golden: route-form normaliser', () => {
  // Validates: route-form-compare 3.9, 2.1, 2.2
  it('normalised value strings, form-route summaries and issue codes equal expected', () => {
    const normalised: Record<string, Record<string, string>> = {};
    const formRoute: Record<string, Record<string, string>> = {};
    const issues: Record<string, string[]> = {};
    for (const { id, list, issues: iss } of normalisedLists) {
      normalised[id] = Object.fromEntries(list.entries.map((e) => [e.drugKey, formatEntry(e)]));
      formRoute[id] = Object.fromEntries(list.entries.map((e) => [e.drugKey, formatFormRoute(e)]));
      const codes = [...new Set(iss.map((i) => i.code))].sort(compareCodeUnits);
      if (codes.length) issues[id] = codes;
    }
    expect(normalised).toEqual(sc.expected.normalised);
    expect(formRoute).toEqual(sc.expected.formRoute);
    expect(issues).toEqual(sc.expected.issues);
  });

  // Validates: route-form-compare 1.4, 1.5, 1.6
  it('issue records carry the item index, the field and the raw text, and every list stays valid', () => {
    const records = normalisedLists.map(({ id, list, issues: iss }) => ({ id, valid: list.valid, issues: iss }));
    expect(records).toEqual([
      { id: 'hospital', valid: true, issues: [{ code: 'UNPARSED_FORM', itemIndex: 2, field: 'form', text: 'effervescent' }] },
      { id: 'gp', valid: true, issues: [
        { code: 'FORM_NOT_IN_FORMULARY', itemIndex: 3, field: 'form', text: 'tablet' },
        { code: 'FORM_NOT_IN_FORMULARY', itemIndex: 5, field: 'form', text: 'syrup' },
      ] },
      { id: 'pharmacy', valid: true, issues: [{ code: 'ROUTE_NOT_IN_FORMULARY', itemIndex: 5, field: 'route', text: 'oral' }] },
    ]);
  });

  // Validates: route-form-compare 1.1, 1.3, 1.5, 1.6, 2.3
  it('entries: a not-stated field is an absent key; a flagged value is kept; flags hold the issue codes', () => {
    const entry = (src: string, key: string) => normalisedLists.find((l) => l.id === src)?.list.entries.find((e) => e.drugKey === key);
    // prednisolone: hospital "effervescent" is unreadable; not filled from the formulary's "tablet"
    const pred = entry('hospital', 'prednisolone-tab');
    expect(pred && 'form' in pred).toBe(false);
    expect(pred && 'route' in pred).toBe(false);
    expect(pred?.flags).toEqual(['UNPARSED_FORM']);
    // atorvastatin: nothing stated anywhere, so no key and no flag
    for (const src of ['hospital', 'gp', 'pharmacy']) {
      const a = entry(src, 'atorvastatin-tab');
      expect(a && ('form' in a || 'route' in a)).toBe(false);
      expect(a?.flags).toEqual([]);
    }
    // amoxicillin: gp's "tablet" differs from the formulary's capsule; kept and flagged, drugKey unchanged
    expect(entry('gp', 'amoxicillin-cap')).toMatchObject({ form: 'tablet', flags: ['FORM_NOT_IN_FORMULARY'] });
    // salbutamol: pharmacy's route "oral" differs from the formulary's inhaled; kept and flagged
    expect(entry('pharmacy', 'salbutamol-inhaler')).toMatchObject({ form: 'inhaler', route: 'oral', flags: ['ROUTE_NOT_IN_FORMULARY'] });
  });
});
