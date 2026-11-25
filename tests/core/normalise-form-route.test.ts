import { describe, expect, it } from 'vitest';
import formularyJson from '../../data/formulary.json';
import {
  FORM_TEXTS,
  ISSUE_CODES,
  ROUTE_TEXTS,
  formatEntry,
  formatFormRoute,
  loadFormulary,
  mapDrug,
  normaliseItem,
  normaliseSourceList,
  renderRaw,
  type DoseForm,
  type Route,
} from '@core';
import { formulary } from '../helpers/data';

const base = formularyJson as { schema: string; items: Record<string, unknown>[] };
const FORMS = Object.keys(FORM_TEXTS) as DoseForm[];
const ROUTES = Object.keys(ROUTE_TEXTS) as Route[];

describe('route-form-compare: normaliser integration', () => {
  // Validates: route-form-compare 1.1
  it('reads form only from raw.form and route only from raw.route, never from the name or the formulary', () => {
    const { entry, issues } = normaliseItem({ name: 'Metformin 500 mg tablet oral', frequency: 'BD' }, formulary);
    expect(entry.drugKey).toBe('metformin-tab');
    expect('form' in entry).toBe(false);
    expect('route' in entry).toBe(false);
    expect(issues).toEqual([]);
    expect(formatFormRoute(entry)).toBe('null|null');
    // Every formulary item, nothing stated: no form or route key on any entry
    for (const item of formulary.items) {
      const e = normaliseItem({ name: item.display }, formulary).entry;
      expect('form' in e || 'route' in e, item.id).toBe(false);
    }
  });

  // Validates: route-form-compare 1.4, 1.6
  it('a foreign-character form keeps the drug mapping as before, and the form is not stated plus UNPARSED_FORM', () => {
    const raw = { name: 'Metformin', form: 'не tablet', strength: '500 mg', frequency: 'BD' };
    const { entry, issues } = normaliseItem(raw, formulary, 4);
    expect(entry.drugKey).toBe(mapDrug(raw.name, raw.form, formulary));
    expect(entry.drugKey).toBe('metformin-tab');
    expect('form' in entry).toBe(false);
    expect(issues).toEqual([{ code: 'UNPARSED_FORM', itemIndex: 4, field: 'form', text: 'не tablet' }]);
    expect(entry.flags).toEqual(['UNPARSED_FORM']);
    expect(normaliseSourceList({ id: 'gp', label: 'GP', kind: 'prescriber', asOf: '2026-11-12', items: [raw] }, formulary).list.valid).toBe(true);
  });

  // Validates: route-form-compare 1.1, 1.4
  it('drug mapping still uses the raw form text, not the word read from it (cross-checked with reference.py --item)', () => {
    const cases: [string, string, string, string | null, string[]][] = [
      // raw form, drugKey, form-route summary, form key, issue codes
      ['inhaler', 'salbutamol-inhaler', 'inhaler|null', 'inhaler', ['UNPARSED_STRENGTH', 'UNPARSED_FREQUENCY']],
      ['MDI', 'unmapped:salbutamol', 'inhaler|null', 'inhaler', ['UNMAPPED_DRUG', 'UNPARSED_STRENGTH', 'UNPARSED_FREQUENCY']],
      ['metered dose inhaler', 'unmapped:salbutamol', 'inhaler|null', 'inhaler', ['UNMAPPED_DRUG', 'UNPARSED_STRENGTH', 'UNPARSED_FREQUENCY']],
      ['не inhaler', 'salbutamol-inhaler', 'null|null', null, ['UNPARSED_STRENGTH', 'UNPARSED_FREQUENCY', 'UNPARSED_FORM']],
    ];
    for (const [form, key, summary, word, codes] of cases) {
      const { entry, issues } = normaliseItem({ name: 'Salbutamol', form }, formulary);
      expect([entry.drugKey, formatFormRoute(entry), entry.form ?? null, issues.map((i) => i.code)], form).toEqual([key, summary, word, codes]);
    }
  });

  // Validates: route-form-compare 1.5, 1.6
  it('a stated form or route that differs from the formulary is kept and flagged; equal ones are not flagged', () => {
    const r = normaliseItem({ name: 'Salbutamol inhaler', form: 'MDI', route: 'PO', strength: '100 mcg', frequency: 'PRN' }, formulary, 1);
    expect(r.entry).toMatchObject({ drugKey: 'salbutamol-inhaler', form: 'inhaler', route: 'oral', flags: ['ROUTE_NOT_IN_FORMULARY'] });
    expect(r.issues).toEqual([{ code: 'ROUTE_NOT_IN_FORMULARY', itemIndex: 1, field: 'route', text: 'PO' }]);
    // unmapped drug: nothing to compare with, so no formulary flag
    const u = normaliseItem({ name: 'Zzyzx', form: 'tab', route: 'oral' }, formulary);
    expect(u.entry).toMatchObject({ form: 'tablet', route: 'oral' });
    expect(u.issues.map((i) => i.code)).not.toContain('FORM_NOT_IN_FORMULARY');
    expect(u.issues.map((i) => i.code)).not.toContain('ROUTE_NOT_IN_FORMULARY');
  });

  // Validates: route-form-compare 1.7
  it('the raw route does not change drugKey, strength, frequency or status, even when it names another drug', () => {
    const raw = { name: 'Metformin', form: 'tab', strength: '500 mg', frequency: 'BD', status: 'held' };
    const without = normaliseItem(raw, formulary).entry;
    for (const route of ['salbutamol inhaler', 'Ventolin', 'oral', '1 g', 'stopped', 'TDS', '']) {
      const withRoute = normaliseItem({ ...raw, route }, formulary).entry;
      expect([withRoute.drugKey, formatEntry(withRoute)], route).toEqual([without.drugKey, formatEntry(without)]);
    }
  });

  // Validates: route-form-compare 2.2, 2.3
  it('renderRaw round trip keeps drugKey, values, form and route for every item, form word and route word', () => {
    for (const item of formulary.items) {
      const values = item.strengths[0] ?? [1];
      const start = normaliseItem({ name: item.display, strength: `${values.join('/')} ${item.canonicalUnit}`, frequency: 'BD' }, formulary).entry;
      for (const form of [undefined, ...FORMS]) {
        for (const route of [undefined, ...ROUTES]) {
          const entry = { ...start, ...(form ? { form } : {}), ...(route ? { route } : {}) };
          const back = normaliseItem(renderRaw(entry), formulary).entry;
          const label = `${item.id} ${String(form)} ${String(route)}`;
          expect([back.drugKey, formatEntry(back), formatFormRoute(back)], label).toEqual([start.drugKey, formatEntry(start), formatFormRoute(entry)]);
          expect('form' in back, label).toBe(form !== undefined);
          expect('route' in back, label).toBe(route !== undefined);
        }
      }
    }
  });

  // Validates: route-form-compare 1.5
  it('loadFormulary rejects an item whose form or route is not a vocabulary word', () => {
    for (const [field, value] of [['form', 'Tablet'], ['form', 'tabs'], ['route', 'by mouth'], ['route', 'nasal']] as const) {
      const r = loadFormulary({ ...base, items: [{ ...base.items[0], [field]: value }] });
      expect(r.ok, `${field} ${value}`).toBe(false);
      if (!r.ok) {
        expect(r.error.code).toBe('FORMULARY_INVALID');
        expect(r.error.message).toContain(`${field} "${value}"`);
      }
    }
  });

  // Validates: route-form-compare 1.6
  it('ISSUE_CODES lists the four new codes', () => {
    for (const c of ['UNPARSED_FORM', 'UNPARSED_ROUTE', 'FORM_NOT_IN_FORMULARY', 'ROUTE_NOT_IN_FORMULARY'] as const) expect(ISSUE_CODES).toContain(c);
  });
});
