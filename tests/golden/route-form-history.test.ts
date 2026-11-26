import { describe, expect, it } from 'vitest';
import {
  applyResolutions,
  blame,
  commitDraft,
  diffCommits,
  fixedClock,
  mergeSources,
  normaliseSourceList,
  renderConflictMarkers,
  renderMarkers,
  replayPriorCommits,
  validateResolution,
  verifyChain,
  type Commit,
  type ConflictId,
  type Decision,
  type MergeResult,
  type ReasonCode,
  type Resolution,
} from '@core';
import { formulary, scenarios } from '../helpers/data';

// Expectations typed by hand from docs/MERGE_SEMANTICS.md sections 7 and 8a, docs/UX_SPEC.md 5.7 and
// route-form-compare requirement 5. Never generated from the code.
const sc = scenarios.find((s) => s.id === 'route-form');
if (!sc) throw new Error('route-form scenario missing');
const lists = sc.sources.map((s) => normaliseSourceList(s, formulary).list);

function merged(base: Commit | null): MergeResult {
  const r = mergeSources(lists, base);
  if (!r.ok) throw new Error(r.error.code);
  return r.value;
}

type Choices = { amoxicillin: Decision; omeprazole: Decision };
/** Decide the whole fixture: amoxicillin FORM and omeprazole ROUTE as given, the rest fixed. One reason code per commit. */
function signOff(parent: Commit | null, choices: Choices, reasonCode: ReasonCode, at: string): Commit {
  const m = merged(parent);
  const steps: [string, Decision][] = [
    ['amoxicillin-cap::FORM', choices.amoxicillin],
    ['omeprazole-cap::ROUTE', choices.omeprazole],
    ['paracetamol-tab::OMISSION', { type: 'include' }],
    ['paracetamol-tab::FORM', { type: 'custom', value: 'tablet' }],
    ['salbutamol-inhaler::ROUTE', { type: 'choose', source: 'pharmacy' }],
  ];
  const rs: Resolution[] = [];
  for (const [id, decision] of steps) {
    const r = validateResolution(m, rs, { conflictId: id as ConflictId, decision, reasonCode, by: { role: 'pharmacist' }, at });
    if (!r.ok) throw new Error(`${id}: ${r.error.code}`);
    rs.push(r.value);
  }
  const c = commitDraft({ merge: m, draft: applyResolutions(m, rs), parent, message: `Sign-off ${at}`, author: { role: 'pharmacist' }, clock: fixedClock(at) });
  if (!c.ok) throw new Error(c.error.code);
  return c.value;
}

// c1: amoxicillin capsule (hospital), omeprazole not stated (gp).
// c2: amoxicillin tablet (gp), the only change.
// c3: omeprazole oral (hospital), the only change.
const c1 = signOff(null, { amoxicillin: { type: 'choose', source: 'hospital' }, omeprazole: { type: 'choose', source: 'gp' } }, 'PER_DISCHARGE_SUMMARY', '2026-11-20T10:00:00Z');
const c2 = signOff(c1, { amoxicillin: { type: 'choose', source: 'gp' }, omeprazole: { type: 'choose', source: 'gp' } }, 'CONFIRMED_WITH_PATIENT', '2026-11-21T10:00:00Z');
const c3 = signOff(c2, { amoxicillin: { type: 'choose', source: 'gp' }, omeprazole: { type: 'choose', source: 'hospital' } }, 'VERIFIED_WITH_PRESCRIBER', '2026-11-22T10:00:00Z');

describe('golden: route-form history (requirements 5.1, 5.2)', () => {
  // Validates: route-form-compare 5.1
  it('a change of form only, then of route only, is one changed item with value strings; null when not stated', () => {
    expect(verifyChain([c1, c2, c3])).toEqual({ ok: true, value: true });
    expect(diffCommits(c1, c2)).toEqual({ added: [], removed: [], changed: [{ drugKey: 'amoxicillin-cap', field: 'form', from: 'capsule', to: 'tablet' }] });
    expect(diffCommits(c2, c3)).toEqual({ added: [], removed: [], changed: [{ drugKey: 'omeprazole-cap', field: 'route', from: 'null', to: 'oral' }] });
    expect(diffCommits(c3, c3)).toEqual({ added: [], removed: [], changed: [] });
  });

  // Validates: route-form-compare 5.1
  it('fields of one medicine come in the order strength, frequency, status, form, route', () => {
    const [p0, p1] = replayPriorCommits(
      [
        { message: 'Before', author: { role: 'clinician' }, at: '2026-11-01T09:00:00Z', items: [{ name: 'Amoxicillin', form: 'tablet', route: 'oral', strength: '500 mg', frequency: 'TDS' }] },
        { message: 'After', author: { role: 'clinician' }, at: '2026-11-02T09:00:00Z', items: [{ name: 'Amoxicillin', form: 'caps', strength: '250 mg', frequency: 'TDS', status: 'stopped' }] },
      ],
      formulary,
    );
    if (!p0 || !p1) throw new Error('two commits expected');
    expect(diffCommits(p0, p1).changed).toEqual([
      { drugKey: 'amoxicillin-cap', field: 'strength', from: '500 mg', to: '250 mg' },
      { drugKey: 'amoxicillin-cap', field: 'status', from: 'active', to: 'stopped' },
      { drugKey: 'amoxicillin-cap', field: 'form', from: 'tablet', to: 'capsule' },
      { drugKey: 'amoxicillin-cap', field: 'route', from: 'oral', to: 'null' },
    ]);
    // a root commit diffs against an empty list: added only
    expect(diffCommits(null, p0)).toEqual({ added: ['amoxicillin-cap'], removed: [], changed: [] });
  });

  // Validates: route-form-compare 5.2
  it('blame treats a change of form or route as a change of the line', () => {
    const line = (drugKey: string, blamed: Commit, reasonCodes: ReasonCode[], last: [Commit, ReasonCode[]] | null) => ({
      drugKey,
      blamedCommitId: blamed.id,
      reasonCodes,
      lastDecision: last && { commitId: last[0].id, reasonCodes: last[1] },
    });
    const v3: [Commit, ReasonCode[]] = [c3, ['VERIFIED_WITH_PRESCRIBER']];
    expect(blame([c1, c2, c3])).toEqual([
      line('amoxicillin-cap', c2, ['CONFIRMED_WITH_PATIENT'], v3), // form changed in c2
      line('atorvastatin-tab', c1, [], null),
      line('metformin-tab', c1, [], null),
      line('omeprazole-cap', c3, ['VERIFIED_WITH_PRESCRIBER'], v3), // route changed in c3
      line('paracetamol-tab', c1, ['PER_DISCHARGE_SUMMARY'], v3),
      line('prednisolone-tab', c1, [], null),
      line('salbutamol-inhaler', c1, ['PER_DISCHARGE_SUMMARY'], v3), // decided the same way each time
    ]);
  });
});

describe('golden: route-form markers (requirement 5.7)', () => {
  const m = merged(null);
  const block = (id: string) => {
    const c = m.conflicts.find((x) => x.id === id);
    if (!c) throw new Error(`no conflict ${id}`);
    return renderConflictMarkers(c);
  };

  // Validates: route-form-compare 5.7
  it('amoxicillin-cap::FORM: one group per value string, null for not stated', () => {
    expect(block('amoxicillin-cap::FORM')).toBe(['amoxicillin-cap  FORM', '<<<<<<< gp', 'tablet', '======= hospital', 'capsule', '=======', 'null', '>>>>>>> pharmacy', ''].join('\n'));
  });

  // Validates: route-form-compare 5.7
  it('salbutamol-inhaler::ROUTE: claimants with the same value share a group; a majority is just a group', () => {
    expect(block('salbutamol-inhaler::ROUTE')).toBe(['salbutamol-inhaler  ROUTE', '<<<<<<< gp, hospital', 'inhaled', '=======', 'oral', '>>>>>>> pharmacy', ''].join('\n'));
  });

  // Validates: route-form-compare 5.7, 3.4
  it('the whole fixture renders one block per conflict in conflict order', () => {
    expect(renderMarkers(m.conflicts, m.sources)).toBe(
      [
        'amoxicillin-cap  FORM', '<<<<<<< gp', 'tablet', '======= hospital', 'capsule', '=======', 'null', '>>>>>>> pharmacy', '',
        'omeprazole-cap  ROUTE', '<<<<<<< gp', 'null', '=======', 'oral', '>>>>>>> hospital, pharmacy', '',
        'paracetamol-tab  OMISSION', '<<<<<<< gp, hospital', 'listed: 500 mg, 4/day, active', '=======', '(not listed)', '>>>>>>> pharmacy', '',
        'paracetamol-tab  FORM', '<<<<<<< gp', 'syrup', '=======', 'tablet', '>>>>>>> hospital', '',
        'salbutamol-inhaler  ROUTE', '<<<<<<< gp, hospital', 'inhaled', '=======', 'oral', '>>>>>>> pharmacy', '',
      ].join('\n'),
    );
  });
});
