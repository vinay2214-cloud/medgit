import { describe, expect, it } from 'vitest';
import routeForm from '../../data/scenarios/route-form.json';
import {
  applyResolutions,
  formatFormRoute,
  mergeSources,
  normaliseSourceList,
  replayPriorCommits,
  validateResolution,
  type Commit,
  type Conflict,
  type ConflictId,
  type MergeResult,
  type PriorCommit,
  type RawSourceList,
  type Resolution,
} from '@core';
import { formulary } from '../helpers/data';

const raw = (routeForm as unknown as { sources: RawSourceList[] }).sources;
const lists = raw.map((s) => normaliseSourceList(s, formulary).list);

function merged(sources = lists, base: Commit | null = null): MergeResult {
  const r = mergeSources(sources, base);
  if (!r.ok) throw new Error(r.error.code);
  return r.value;
}
function base(items: PriorCommit['items']): Commit {
  const h = replayPriorCommits([{ message: 'Base', author: { role: 'pharmacist' }, at: '2026-11-01T09:00:00Z', items }], formulary);
  const c = h[0];
  if (!c) throw new Error('no base');
  return c;
}
const summary = (c: Conflict) => ({ id: c.id, claims: c.claims.map((cl) => [cl.source, cl.entry ? formatFormRoute(cl.entry) : null]) });

describe('golden: route-form merge', () => {
  // Validates: route-form-compare 3.3, 2.3
  it('a clean entry holds the agreed form and route; a shared not-stated value stays an absent key', () => {
    const m = merged();
    const byKey = Object.fromEntries(m.clean.map((c) => [c.entry.drugKey, c.entry]));
    expect(byKey['metformin-tab']).toMatchObject({ form: 'tablet', route: 'oral' });
    for (const k of ['atorvastatin-tab', 'prednisolone-tab']) {
      const e = byKey[k];
      expect(e && ('form' in e || 'route' in e), k).toBe(false);
    }
  });

  // Validates: route-form-compare 3.1, 3.2, 3.5
  it('FORM and ROUTE claims hold each listing source, and "not stated" is a claim, not an omission', () => {
    const m = merged();
    const pick = (id: string) => m.conflicts.find((c) => c.id === id);
    const amox = pick('amoxicillin-cap::FORM');
    expect(amox && summary(amox)).toEqual({ id: 'amoxicillin-cap::FORM', claims: [['gp', 'tablet|null'], ['hospital', 'capsule|null'], ['pharmacy', 'null|null']] });
    const pharmacyClaim = amox?.claims.find((c) => c.source === 'pharmacy')?.entry;
    expect(pharmacyClaim && 'form' in pharmacyClaim).toBe(false);
    // listing sources only: pharmacy does not list paracetamol
    const para = pick('paracetamol-tab::FORM');
    expect(para && summary(para)).toEqual({ id: 'paracetamol-tab::FORM', claims: [['gp', 'syrup|null'], ['hospital', 'tablet|null']] });
  });

  // Same cases as the oracle self-test (docs/reference/reference.py SELF_TESTS), typed by hand from section 3.
  // Validates: route-form-compare 3.1, 3.2, 3.3, 3.5
  it.each([
    ['form stated vs not stated', { form: 'capsule' }, {}, ['amoxicillin-cap::FORM'], { gp: 'capsule|null', hospital: 'null|null' }],
    ['form stated twice vs not stated', { form: 'caps' }, {}, ['amoxicillin-cap::FORM'], { gp: 'capsule|null', hospital: 'null|null' }],
    ['form not stated in both', {}, {}, [], null],
    ['route stated vs not stated', {}, { route: 'oral' }, ['amoxicillin-cap::ROUTE'], { gp: 'null|null', hospital: 'null|oral' }],
    ['route not stated in both', {}, {}, [], null],
    ['foreign-character form vs tablet', { form: 'не tablet' }, { form: 'tablet' }, ['amoxicillin-cap::FORM'], { gp: 'null|null', hospital: 'tablet|null' }],
  ] as const)('%s', (_name, gpExtra, hospitalExtra, ids, claims) => {
    const amox = { name: 'Amoxicillin', strength: '500 mg', frequency: 'TDS' };
    const gp: RawSourceList = { id: 'gp', label: 'GP', kind: 'prescriber', asOf: '2026-11-12', items: [{ ...amox, ...gpExtra }] };
    const hospital: RawSourceList = { id: 'hospital', label: 'Hospital', kind: 'prescriber', asOf: '2026-11-18', items: [{ ...amox, ...hospitalExtra }] };
    // a third source that agrees with gp: a majority of two still does not win
    const pharmacy: RawSourceList = { ...gp, id: 'pharmacy', label: 'Pharmacy', kind: 'dispenser' };
    for (const sources of [[gp, hospital], [gp, hospital, pharmacy]]) {
      const m = merged(sources.map((s) => normaliseSourceList(s, formulary).list));
      expect(m.conflicts.map((c) => c.id)).toEqual(ids);
      expect(m.clean.map((c) => c.entry.drugKey)).toEqual(ids.length === 0 ? ['amoxicillin-cap'] : []);
      if (claims) {
        const want = sources.length === 3 ? { ...claims, pharmacy: claims.gp } : claims;
        expect(Object.fromEntries(m.conflicts[0]?.claims.map((cl) => [cl.source, cl.entry ? formatFormRoute(cl.entry) : null]) ?? [])).toEqual(want);
      }
    }
  });

  // Validates: route-form-compare 3.4
  it('kinds of one medicine follow OMISSION, DOSE, FREQUENCY, STATUS, FORM, ROUTE', () => {
    const a: RawSourceList = { id: 'a', label: 'A', kind: 'prescriber', asOf: '2026-11-01', items: [{ name: 'Amoxicillin', form: 'tablet', route: 'oral', strength: '500 mg', frequency: 'TDS', status: 'stopped' }] };
    const b: RawSourceList = { id: 'b', label: 'B', kind: 'prescriber', asOf: '2026-11-02', items: [{ name: 'Amoxicillin', form: 'capsule', strength: '250 mg', frequency: 'BD' }] };
    const c: RawSourceList = { id: 'c', label: 'C', kind: 'dispenser', asOf: '2026-11-03', items: [] };
    const m = merged([c, b, a].map((s) => normaliseSourceList(s, formulary).list));
    expect(m.conflicts.map((x) => x.id)).toEqual([
      'amoxicillin-cap::OMISSION',
      'amoxicillin-cap::DOSE',
      'amoxicillin-cap::FREQUENCY',
      'amoxicillin-cap::STATUS',
      'amoxicillin-cap::FORM',
      'amoxicillin-cap::ROUTE',
    ]);
  });

  // Validates: route-form-compare 3.6
  it('changeVsBase compares all five fields; absent on both sides is equal, absent against stated is changed', () => {
    const b1 = base([
      { name: 'Metformin', form: 'tablets', route: 'orally', strength: '500 mg', frequency: 'BD' }, // same words
      { name: 'Atorvastatin', form: 'tablet', strength: '20 mg', frequency: 'OD' }, // form stated in base only
      { name: 'Prednisolone', route: 'oral', strength: '5 mg', frequency: 'OD' }, // route stated in base only
    ]);
    const change = (m: MergeResult) => Object.fromEntries(m.clean.map((c) => [c.entry.drugKey, c.changeVsBase]));
    expect(change(merged(lists, b1))).toEqual({ 'atorvastatin-tab': 'changed', 'metformin-tab': 'unchanged', 'prednisolone-tab': 'changed' });
    const b2 = base([
      { name: 'Metformin', form: 'capsule', route: 'oral', strength: '500 mg', frequency: 'BD' }, // different form
      { name: 'Atorvastatin', strength: '20 mg', frequency: 'OD' }, // absent both sides
      { name: 'Prednisolone', strength: '5 mg', frequency: 'OD' }, // absent both sides
    ]);
    expect(change(merged(lists, b2))).toEqual({ 'atorvastatin-tab': 'unchanged', 'metformin-tab': 'changed', 'prednisolone-tab': 'unchanged' });
  });

  // Validates: route-form-compare 3.7
  it('the same result for any order of the sources; the same conflicts with no base and with bases holding any forms and routes', () => {
    const none = merged();
    const [h, g, p] = lists;
    if (!h || !g || !p) throw new Error('three sources expected');
    for (const order of [[p, g, h], [g, p, h], [h, p, g]]) expect(merged(order)).toEqual(none);
    const bases = [
      base([{ name: 'Amoxicillin', form: 'syrup', route: 'iv', strength: '500 mg', frequency: 'TDS' }, { name: 'Omeprazole', route: 'oral', strength: '20 mg', frequency: 'OD' }]),
      base([{ name: 'Salbutamol inhaler', route: 'oral', strength: '100 mcg', frequency: 'PRN' }, { name: 'Paracetamol', form: 'tablet', strength: '500 mg', frequency: 'QDS' }]),
    ];
    for (const b of bases) expect(merged(lists, b).conflicts).toEqual(none.conflicts);
  });

  // Interim guard until task 7 adds choose and custom on FORM and ROUTE (requirements 4.1 to 4.4).
  // Validates: route-form-compare 4.5, 3.5
  it('until task 7 a FORM or ROUTE conflict takes only escalation; nothing is written and the list cannot be signed off', () => {
    const m = merged();
    const at = '2026-11-20T09:00:00Z';
    const ask = (existing: Resolution[], conflictId: string, decision: Resolution['decision'], role: 'clinician' | 'pharmacist' = 'pharmacist') =>
      validateResolution(m, existing, { conflictId: conflictId as ConflictId, decision, reasonCode: decision.type === 'escalate' ? 'NEEDS_PHARMACIST_REVIEW' : 'PER_DISCHARGE_SUMMARY', by: { role }, at });
    for (const id of ['amoxicillin-cap::FORM', 'salbutamol-inhaler::ROUTE']) {
      expect(ask([], id, { type: 'choose', source: 'hospital' }).ok, id).toBe(false);
      expect(ask([], id, { type: 'custom', value: 'stopped' }), id).toMatchObject({ ok: false, error: { code: 'INVALID_DECISION' } });
      expect(ask([], id, { type: 'custom', value: 'tablet' } as unknown as Resolution['decision']).ok, id).toBe(false);
    }
    const esc = ask([], 'amoxicillin-cap::FORM', { type: 'escalate' }, 'clinician');
    expect(esc.ok).toBe(true);
    if (!esc.ok) return;
    expect(ask([esc.value], 'amoxicillin-cap::FORM', { type: 'choose', source: 'hospital' }).ok).toBe(false);
    // A forged event (for example from a file) is ignored by the draft, not applied.
    const forged: Resolution = { seq: 2, conflictId: 'amoxicillin-cap::FORM', decision: { type: 'custom', value: 'stopped' }, reasonCode: 'CLINICAL_JUDGEMENT', by: { role: 'pharmacist' }, at };
    const draft = applyResolutions(m, [esc.value, forged]);
    expect(draft.states['amoxicillin-cap::FORM']).toBe('escalated');
    expect(draft.pendingDrugKeys).toContain('amoxicillin-cap');
    expect(draft.entries.map((e) => e.drugKey)).not.toContain('amoxicillin-cap');
    expect(draft.canCommit).toBe(false);
  });
});
