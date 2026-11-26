import { describe, expect, it } from 'vitest';
import {
  applyResolutions,
  commitDraft,
  fixedClock,
  formatEntry,
  formatFormRoute,
  mergeSources,
  normaliseSourceList,
  validateResolution,
  verifyChain,
  type ConflictId,
  type Decision,
  type MergeResult,
  type RawSourceList,
  type Resolution,
  type ResolveErrorCode,
  type Role,
} from '@core';
import { formulary, heroScenario, scenarioMerge, scenarios } from '../helpers/data';

// Expectations typed by hand from docs/MERGE_SEMANTICS.md sections 4, 5 and 8a.
const sc = scenarios.find((s) => s.id === 'route-form');
if (!sc) throw new Error('route-form scenario missing');
const fixture = sc;

function merged(sources: RawSourceList[] = fixture.sources): MergeResult {
  const r = mergeSources(sources.map((s) => normaliseSourceList(s, formulary).list), null);
  if (!r.ok) throw new Error(r.error.code);
  return r.value;
}

const at = '2026-11-20T09:00:00Z';
function ask(m: MergeResult, existing: Resolution[], conflictId: string, decision: Decision, role: Role = 'clinician') {
  const reasonCode = decision.type === 'escalate' ? 'NEEDS_PHARMACIST_REVIEW' : 'PER_DISCHARGE_SUMMARY';
  return validateResolution(m, existing, { conflictId: conflictId as ConflictId, decision, reasonCode, by: { role }, at });
}
/** Run decisions through validateResolution, as the app does; throws if one is refused. */
function decide(m: MergeResult, steps: [string, Decision, Role?][]): Resolution[] {
  const out: Resolution[] = [];
  for (const [id, d, role] of steps) {
    const r = ask(m, out, id, d, role);
    if (!r.ok) throw new Error(`${id} ${JSON.stringify(d)}: ${r.error.code}`);
    out.push(r.value);
  }
  return out;
}
const custom = (value: unknown) => ({ type: 'custom', value }) as Decision;
const entryOf = (m: MergeResult, rs: Resolution[], drugKey: string) => applyResolutions(m, rs).entries.find((e) => e.drugKey === drugKey);

describe('golden: route-form decisions (requirement 4)', () => {
  // Validates: route-form-compare 4.1, 4.2
  it('the decision table on the fixture: allowed and refused decisions on FORM and ROUTE conflicts', () => {
    const m = merged();
    const ok = null;
    const table: [string, Decision, ResolveErrorCode | null][] = [
      // amoxicillin-cap::FORM, claims gp tablet, hospital capsule, pharmacy not stated
      ['amoxicillin-cap::FORM', { type: 'choose', source: 'gp' }, ok],
      ['amoxicillin-cap::FORM', { type: 'choose', source: 'hospital' }, ok],
      ['amoxicillin-cap::FORM', { type: 'choose', source: 'pharmacy' }, ok],
      ['amoxicillin-cap::FORM', { type: 'choose', source: 'patient' }, 'NOT_A_CLAIMANT'],
      ['amoxicillin-cap::FORM', custom('capsule'), ok],
      ['amoxicillin-cap::FORM', custom('oral-suspension'), ok],
      ['amoxicillin-cap::FORM', custom('eye-drops'), ok],
      ['amoxicillin-cap::FORM', custom('Tablet'), 'INVALID_DECISION'],
      ['amoxicillin-cap::FORM', custom('tabs'), 'INVALID_DECISION'],
      ['amoxicillin-cap::FORM', custom(' tablet'), 'INVALID_DECISION'],
      ['amoxicillin-cap::FORM', custom('eye drops'), 'INVALID_DECISION'],
      ['amoxicillin-cap::FORM', custom('oral'), 'INVALID_DECISION'],
      ['amoxicillin-cap::FORM', custom('stopped'), 'INVALID_DECISION'],
      ['amoxicillin-cap::FORM', custom(''), 'INVALID_DECISION'],
      ['amoxicillin-cap::FORM', custom(null), 'INVALID_DECISION'],
      ['amoxicillin-cap::FORM', custom('constructor'), 'INVALID_DECISION'],
      ['amoxicillin-cap::FORM', custom('__proto__'), 'INVALID_DECISION'],
      ['amoxicillin-cap::FORM', custom({ values: [5], unit: 'mg' }), 'INVALID_DECISION'],
      ['amoxicillin-cap::FORM', custom({ kind: 'prn' }), 'INVALID_DECISION'],
      ['amoxicillin-cap::FORM', { type: 'include' }, 'INVALID_DECISION'],
      ['amoxicillin-cap::FORM', { type: 'exclude' }, 'INVALID_DECISION'],
      ['amoxicillin-cap::FORM', { type: 'escalate' }, ok],
      // paracetamol-tab::FORM: claims cover listing sources only (gp, hospital); pharmacy does not list it
      ['paracetamol-tab::FORM', { type: 'choose', source: 'pharmacy' }, 'NOT_A_CLAIMANT'],
      ['paracetamol-tab::FORM', { type: 'choose', source: 'gp' }, ok],
      // salbutamol-inhaler::ROUTE, claims gp inhaled, hospital inhaled, pharmacy oral
      ['salbutamol-inhaler::ROUTE', { type: 'choose', source: 'pharmacy' }, ok],
      ['salbutamol-inhaler::ROUTE', custom('inhaled'), ok],
      ['salbutamol-inhaler::ROUTE', custom('subcutaneous'), ok],
      ['salbutamol-inhaler::ROUTE', custom('Inhaled'), 'INVALID_DECISION'],
      ['salbutamol-inhaler::ROUTE', custom('inh'), 'INVALID_DECISION'],
      ['salbutamol-inhaler::ROUTE', custom('PO'), 'INVALID_DECISION'],
      ['salbutamol-inhaler::ROUTE', custom('inhaler'), 'INVALID_DECISION'],
      ['salbutamol-inhaler::ROUTE', custom('active'), 'INVALID_DECISION'],
      ['salbutamol-inhaler::ROUTE', { type: 'include' }, 'INVALID_DECISION'],
      ['salbutamol-inhaler::ROUTE', { type: 'exclude' }, 'INVALID_DECISION'],
      // omeprazole-cap::ROUTE, claims gp not stated, hospital oral, pharmacy oral
      ['omeprazole-cap::ROUTE', { type: 'choose', source: 'gp' }, ok],
      ['omeprazole-cap::ROUTE', custom('sublingual'), ok],
    ];
    const got = table.map(([id, d]) => {
      const r = ask(m, [], id, d, 'pharmacist');
      return r.ok ? null : r.error.code;
    });
    expect(got).toEqual(table.map(([, , want]) => want));
    // The same refusals hold in the draft for events that did not come through validateResolution (a file):
    // they are discarded and the conflict stays open.
    for (const [id, d, want] of table) {
      if (want === null) continue;
      const forged: Resolution = { seq: 1, conflictId: id as ConflictId, decision: d, reasonCode: 'PER_DISCHARGE_SUMMARY', by: { role: 'pharmacist' }, at };
      expect(applyResolutions(m, [forged]).states[id as ConflictId], `${id} ${JSON.stringify(d)}`).toBe('open');
    }
  });

  // Validates: route-form-compare 4.2
  it('a form or route word is never accepted as the value of another field', () => {
    const m = scenarioMerge(heroScenario);
    for (const [id, value] of [
      ['aspirin-tab::STATUS', 'tablet'],
      ['aspirin-tab::STATUS', 'oral'],
      ['amlodipine-tab::DOSE', 'tablet'],
      ['metformin-tab::FREQUENCY', 'inhaled'],
    ] as const) {
      expect(ask(m, [], id, custom(value), 'pharmacist'), `${id} ${value}`).toMatchObject({ ok: false, error: { code: 'INVALID_DECISION' } });
    }
    // An event from a file that holds one anyway is discarded by the draft: the conflict stays open and
    // no field takes the word.
    const forged: Resolution = { seq: 1, conflictId: 'aspirin-tab::STATUS', decision: custom('tablet'), reasonCode: 'CLINICAL_JUDGEMENT', by: { role: 'pharmacist' }, at };
    const d = applyResolutions(m, [forged]);
    expect(d.states['aspirin-tab::STATUS']).toBe('open');
    expect(d.entries.find((e) => e.drugKey === 'aspirin-tab')).toBeUndefined();
    expect(d.effective).toEqual([]);
  });

  // Validates: route-form-compare 4.3, 4.4
  it('choose takes the claimant\'s word; a claimant that states none leaves the key absent, never the first listing source\'s word', () => {
    const m = merged();
    // amoxicillin: the drafted entry starts from gp (first listing source by id), which states tablet.
    const pick = (source: string) => entryOf(m, decide(m, [['amoxicillin-cap::FORM', { type: 'choose', source }]]), 'amoxicillin-cap');
    expect(pick('gp')).toMatchObject({ form: 'tablet' });
    expect(pick('hospital')).toMatchObject({ form: 'capsule' });
    const none = pick('pharmacy');
    expect(none && 'form' in none).toBe(false);
    expect(none && formatFormRoute(none)).toBe('null|null');
    expect(none && formatEntry(none)).toBe('500 mg|3/day|active');
    // Same for route, with the first listing source (a) stating one and the chosen one (b) not.
    const a: RawSourceList = { id: 'a', label: 'A', kind: 'prescriber', asOf: '2026-11-01', items: [{ name: 'Omeprazole', route: 'oral', strength: '20 mg', frequency: 'OD' }] };
    const b: RawSourceList = { id: 'b', label: 'B', kind: 'prescriber', asOf: '2026-11-02', items: [{ name: 'Omeprazole', strength: '20 mg', frequency: 'OD' }] };
    const m2 = merged([a, b]);
    const route = entryOf(m2, decide(m2, [['omeprazole-cap::ROUTE', { type: 'choose', source: 'b' }]]), 'omeprazole-cap');
    expect(route && 'route' in route).toBe(false);
    expect(entryOf(m2, decide(m2, [['omeprazole-cap::ROUTE', { type: 'choose', source: 'a' }]]), 'omeprazole-cap')).toMatchObject({ route: 'oral' });
  });

  // Validates: route-form-compare 4.3, 4.4
  it('each decision writes only its own field when one medicine has several field conflicts', () => {
    // a (first by id, so the template): 500 mg, 3/day, tablet, oral. b: 250 mg, 2/day, capsule, no route.
    const a: RawSourceList = { id: 'a', label: 'A', kind: 'prescriber', asOf: '2026-11-01', items: [{ name: 'Amoxicillin', form: 'tablet', route: 'oral', strength: '500 mg', frequency: 'TDS' }] };
    const b: RawSourceList = { id: 'b', label: 'B', kind: 'prescriber', asOf: '2026-11-02', items: [{ name: 'Amoxicillin', form: 'capsule', strength: '250 mg', frequency: 'BD' }] };
    const m = merged([a, b]);
    expect(m.conflicts.map((c) => c.kind)).toEqual(['DOSE', 'FREQUENCY', 'FORM', 'ROUTE']);
    const rs = decide(m, [
      ['amoxicillin-cap::DOSE', { type: 'choose', source: 'b' }],
      ['amoxicillin-cap::FREQUENCY', custom({ kind: 'scheduled', perDay: 4 })],
      ['amoxicillin-cap::FORM', { type: 'choose', source: 'a' }],
      ['amoxicillin-cap::ROUTE', { type: 'choose', source: 'b' }],
    ]);
    const e = entryOf(m, rs, 'amoxicillin-cap');
    expect(e && [formatEntry(e), formatFormRoute(e), 'route' in e]).toEqual(['250 mg|4/day|active', 'tablet|null', false]);
    // The other way round: FORM custom, ROUTE from a, DOSE and FREQUENCY from a.
    const rs2 = decide(m, [
      ['amoxicillin-cap::DOSE', { type: 'choose', source: 'a' }],
      ['amoxicillin-cap::FREQUENCY', { type: 'choose', source: 'b' }],
      ['amoxicillin-cap::FORM', custom('oral-suspension')],
      ['amoxicillin-cap::ROUTE', { type: 'choose', source: 'a' }],
    ]);
    const e2 = entryOf(m, rs2, 'amoxicillin-cap');
    expect(e2 && [formatEntry(e2), formatFormRoute(e2)]).toEqual(['500 mg|2/day|active', 'oral-suspension|oral']);
  });

  // Validates: route-form-compare 4.2, 4.4
  it('custom writes the typed word into its own field only, marked manual', () => {
    const m = merged();
    const rs = decide(m, [['amoxicillin-cap::FORM', custom('oral-suspension'), 'pharmacist'], ['salbutamol-inhaler::ROUTE', custom('subcutaneous')]]);
    const d = applyResolutions(m, rs);
    const amox = d.entries.find((e) => e.drugKey === 'amoxicillin-cap');
    expect(amox && [formatFormRoute(amox), formatEntry(amox)]).toEqual(['oral-suspension|null', '500 mg|3/day|active']);
    const salb = d.entries.find((e) => e.drugKey === 'salbutamol-inhaler');
    expect(salb && [formatFormRoute(salb), formatEntry(salb)]).toEqual(['inhaler|subcutaneous', '100 mcg|prn|active']);
    expect(d.effective.filter((r) => r.manual).map((r) => r.conflictId)).toEqual(['amoxicillin-cap::FORM', 'salbutamol-inhaler::ROUTE']);
  });

  // Validates: route-form-compare 4.5
  it('escalation applies unchanged: after escalate only a pharmacist decides a FORM or ROUTE conflict', () => {
    const m = merged();
    for (const id of ['amoxicillin-cap::FORM', 'omeprazole-cap::ROUTE']) {
      const esc = decide(m, [[id, { type: 'escalate' }, 'clinician']]);
      expect(applyResolutions(m, esc).states[id as ConflictId]).toBe('escalated');
      expect(ask(m, esc, id, { type: 'choose', source: 'hospital' }, 'clinician'), id).toMatchObject({ ok: false, error: { code: 'NOT_AUTHORISED' } });
      expect(ask(m, esc, id, custom(id.endsWith('FORM') ? 'capsule' : 'oral'), 'clinician'), id).toMatchObject({ ok: false, error: { code: 'NOT_AUTHORISED' } });
      expect(ask(m, esc, id, { type: 'escalate' }, 'clinician').ok, id).toBe(true);
      const byPharmacist = ask(m, esc, id, { type: 'choose', source: 'hospital' }, 'pharmacist');
      expect(byPharmacist.ok, id).toBe(true);
      if (byPharmacist.ok) expect(applyResolutions(m, [...esc, byPharmacist.value]).states[id as ConflictId]).toBe('resolved');
      // A clinician event after the escalation (for example from a file) is not applied.
      const forged: Resolution = { seq: 2, conflictId: id as ConflictId, decision: { type: 'choose', source: 'hospital' }, reasonCode: 'PER_DISCHARGE_SUMMARY', by: { role: 'clinician' }, at };
      expect(applyResolutions(m, [...esc, forged]).states[id as ConflictId]).toBe('escalated');
    }
  });

  // Validates: route-form-compare 4.6
  it('exclude on paracetamol supersedes its FORM conflict and leaves it off', () => {
    const m = merged();
    const d = applyResolutions(m, decide(m, [['paracetamol-tab::OMISSION', { type: 'exclude' }]]));
    expect(d.states['paracetamol-tab::FORM']).toBe('superseded');
    expect(d.excluded).toEqual(['paracetamol-tab']);
    expect(d.entries.map((e) => e.drugKey)).not.toContain('paracetamol-tab');
    // include instead keeps the FORM conflict open, so paracetamol waits
    const inc = applyResolutions(m, decide(m, [['paracetamol-tab::OMISSION', { type: 'include' }]]));
    expect(inc.states['paracetamol-tab::FORM']).toBe('open');
    expect(inc.pendingDrugKeys).toContain('paracetamol-tab');
  });

  // Validates: route-form-compare 4.3, 4.4
  it('with every conflict decided the fixture can be signed off, and each entry holds a claimant\'s, shared or typed word', () => {
    const m = merged();
    const rs = decide(m, [
      ['amoxicillin-cap::FORM', { type: 'choose', source: 'hospital' }],
      ['omeprazole-cap::ROUTE', { type: 'choose', source: 'gp' }],
      ['paracetamol-tab::OMISSION', { type: 'include' }],
      ['paracetamol-tab::FORM', custom('tablet')],
      ['salbutamol-inhaler::ROUTE', { type: 'choose', source: 'pharmacy' }],
    ]);
    const d = applyResolutions(m, rs);
    expect(d.canCommit).toBe(true);
    expect(Object.fromEntries(d.entries.map((e) => [e.drugKey, formatFormRoute(e)]))).toEqual({
      'amoxicillin-cap': 'capsule|null', // chosen: hospital
      'atorvastatin-tab': 'null|null', // agreed, none stated
      'metformin-tab': 'tablet|oral', // agreed
      'omeprazole-cap': 'null|null', // chosen: gp, which states no route
      'paracetamol-tab': 'tablet|null', // typed
      'prednisolone-tab': 'null|null', // agreed (hospital's form unreadable)
      'salbutamol-inhaler': 'inhaler|oral', // agreed form, chosen route: pharmacy
    });
    const c = commitDraft({ merge: m, draft: d, parent: null, message: 'Decided', author: { role: 'pharmacist' }, clock: fixedClock('2026-11-20T10:00:00Z') });
    expect(c.ok).toBe(true);
    if (c.ok) expect(verifyChain([c.value])).toEqual({ ok: true, value: true });
  });
});
