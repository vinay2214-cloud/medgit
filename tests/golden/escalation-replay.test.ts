import { describe, expect, it } from 'vitest';
import {
  applyResolutions,
  escalationProblem,
  exportCaseFile,
  fixedClock,
  importCaseFile,
  mergeSources,
  normaliseSourceList,
  validateResolution,
  type CaseState,
  type Commit,
  type ConflictId,
  type Decision,
  type Resolution,
  type Role,
} from '@core';
import { formulary, heroAfterCommit, heroScenario, runHeroDemo, scenarioHistory, scenarioMerge } from '../helpers/data';

// Hand-typed expectations. The rule is merge-engine 7.2; the import check is interop-export 2.2 (amended).
const REFUSED = 'is not valid: only a pharmacist can decide an escalated conflict';
const AMLODIPINE = 'amlodipine-tab::DOSE' as ConflictId;
const clock = fixedClock('2026-11-20T10:05:00Z');

function ev(seq: number, role: Role, decision: Decision, conflictId: ConflictId = AMLODIPINE): Resolution {
  const reasonCode = decision.type === 'escalate' ? 'NEEDS_PHARMACIST_REVIEW' : 'PER_DISPENSING_RECORD';
  return { seq, conflictId, decision, reasonCode, by: { role }, at: `2026-11-20T09:${String(10 + seq).padStart(2, '0')}:00Z` };
}
const ESCALATE: Decision = { type: 'escalate' };
const HOSPITAL: Decision = { type: 'choose', source: 'hospital' };

/** Hero with its two prior commits and the given working events. */
function heroCase(resolutions: Resolution[], history: Commit[] = scenarioHistory(heroScenario)): CaseState {
  return { scenarioId: 'hero', patient: heroScenario.patient, syntheticNotice: heroScenario.syntheticNotice, rawSources: heroScenario.sources, history, resolutions };
}
const roundTrip = (s: CaseState) => importCaseFile(exportCaseFile(s, clock));
const refused = (path: string) => ({ ok: false, error: { code: 'CASEFILE_INVALID', message: `${path} ${REFUSED}` } });

describe('golden: escalation replay on case-file import', () => {
  // Validates: interop-export 2.1, 2.2, merge-engine 7.2, 7.3
  it('the hero demo file imports as recorded, and is rejected when the pharmacist step on amlodipine is recorded by a clinician', () => {
    const { resolutions } = runHeroDemo();
    // Step 2 is the clinician's escalation, step 3 the pharmacist's choice on the same conflict.
    expect(resolutions.slice(1, 3).map((r) => [r.conflictId, r.decision.type, r.by.role])).toEqual([
      [AMLODIPINE, 'escalate', 'clinician'],
      [AMLODIPINE, 'choose', 'pharmacist'],
    ]);
    const asRecorded = heroCase(resolutions);
    expect(roundTrip(asRecorded)).toEqual({ ok: true, value: asRecorded });
    const forged = heroCase(resolutions.map((r, i) => (i === 2 ? { ...r, by: { role: 'clinician', name: 'Demo Clinician' } } : r)));
    expect(roundTrip(forged)).toEqual(refused('resolutions[2]'));
  });

  // Validates: interop-export 2.1, 2.2, merge-engine 7.1, 7.4
  it('only events after the escalation are checked: decide then escalate imports and the conflict is escalated; a clinician decision after it is rejected', () => {
    const before = heroCase([ev(1, 'clinician', HOSPITAL), ev(2, 'clinician', ESCALATE)]);
    const back = roundTrip(before);
    expect(back).toEqual({ ok: true, value: before });
    expect(applyResolutions(scenarioMerge(heroScenario), before.resolutions).states[AMLODIPINE]).toBe('escalated');
    // A clinician decision on a conflict with no escalation, on another conflict in the same file, is fine.
    const other = ev(3, 'clinician', { type: 'choose', source: 'hospital' }, 'metformin-tab::FREQUENCY' as ConflictId);
    expect(roundTrip(heroCase([...before.resolutions, other])).ok).toBe(true);
    expect(roundTrip(heroCase([...before.resolutions, other, ev(4, 'clinician', HOSPITAL)]))).toEqual(refused('resolutions[3]'));
  });

  // Validates: interop-export 2.2, merge-engine 7.2
  it('replays in seq order, not file order, and equal seqs keep file order', () => {
    // File order: decision first, but its seq is after the escalation.
    expect(roundTrip(heroCase([ev(2, 'clinician', HOSPITAL), ev(1, 'clinician', ESCALATE)]))).toEqual(refused('resolutions[0]'));
    const tieEscalateFirst = heroCase([ev(1, 'clinician', ESCALATE), ev(1, 'clinician', HOSPITAL)]);
    expect(roundTrip(tieEscalateFirst)).toEqual(refused('resolutions[1]'));
    const tieDecisionFirst = heroCase([ev(1, 'clinician', HOSPITAL), ev(1, 'clinician', ESCALATE)]);
    expect(roundTrip(tieDecisionFirst)).toEqual({ ok: true, value: tieDecisionFirst });
  });

  // Validates: interop-export 2.2
  it('with two refused resolutions the message names the first in seq order', () => {
    const metformin = 'metformin-tab::FREQUENCY' as ConflictId;
    const file = heroCase([
      ev(1, 'clinician', ESCALATE),
      ev(4, 'clinician', HOSPITAL), // refused, second in seq order
      ev(2, 'clinician', ESCALATE, metformin),
      ev(3, 'clinician', HOSPITAL, metformin), // refused, first in seq order
    ]);
    expect(roundTrip(file)).toEqual(refused('resolutions[3]'));
  });

  // Validates: interop-export 2.2, merge-engine 7.2
  it('decisions carried from the head commit are replayed first, only when the head covers the sources', () => {
    const { history } = heroAfterCommit();
    const head = history[2];
    if (!head) throw new Error('three commits expected');
    const at = head.resolutions.findIndex((r) => r.conflictId === AMLODIPINE);
    expect(head.resolutions[at]).toMatchObject({ decision: HOSPITAL, by: { role: 'pharmacist' } });
    // As committed: the carried decision is the pharmacist's choice, so a clinician may re-decide.
    const later = ev(20, 'clinician', { type: 'choose', source: 'gp' });
    expect(roundTrip(heroCase([later], history)).ok).toBe(true);
    // Hand-edited head: the carried decision on amlodipine is an escalation (the chain no longer verifies;
    // that is reported by verifyChain, not by import).
    const escalatedHead: Commit = { ...head, resolutions: head.resolutions.map((r, i) => (i === at ? { ...r, decision: ESCALATE, reasonCode: 'NEEDS_PHARMACIST_REVIEW' } : r)) };
    const edited = [...history.slice(0, 2), escalatedHead];
    expect(roundTrip(heroCase([later], edited))).toEqual(refused('resolutions[0]'));
    expect(roundTrip(heroCase([{ ...later, by: { role: 'pharmacist' } }], edited)).ok).toBe(true);
    // The same file whose sources are not the ones the head signed off: nothing is carried, nothing refused.
    const moved = { ...heroCase([later], edited), rawSources: heroScenario.sources.map((s, i) => (i === 0 ? { ...s, asOf: '2026-11-19' } : s)) };
    expect(roundTrip(moved).ok).toBe(true);
    // Working events are replayed after the carried decisions whatever their seq (2.2): a working clinician
    // decision numbered below the carried escalation is still refused.
    const s = head.resolutions[at]?.seq ?? 0;
    expect(roundTrip(heroCase([ev(s - 1, 'clinician', HOSPITAL)], edited))).toEqual(refused('resolutions[0]'));
    // Hand-edited numbering the engine never produces (new events are numbered above every carried one): a working
    // pharmacist decision numbered below the carried escalation ends it for the import, so the file imports. The
    // draft reads one seq order (escalation after that decision) and fails closed: the conflict stays escalated.
    const working = [ev(s - 1, 'pharmacist', { type: 'choose', source: 'gp' }), ev(s + 1, 'clinician', HOSPITAL)];
    expect(roundTrip(heroCase(working, edited)).ok).toBe(true);
    expect(applyResolutions(scenarioMerge(heroScenario), [...escalatedHead.resolutions, ...working]).states[AMLODIPINE]).toBe('escalated');
    // Two carried resolutions on one conflict (hand-edited): the second is checked against the first.
    const twice: Commit = { ...head, resolutions: [...escalatedHead.resolutions, { ...ev(21, 'clinician', HOSPITAL), manual: false }] };
    expect(roundTrip(heroCase([], [...history.slice(0, 2), twice]))).toEqual(refused(`history[2].resolutions[${twice.resolutions.length - 1}]`));
  });
});

describe('golden: escalation replay in the draft and the gate', () => {
  // Validates: merge-engine 7.2, 7.5, 9.3
  it('applyResolutions fails closed: a clinician decision after an escalation is not applied and the conflict stays escalated', () => {
    const m = scenarioMerge(heroScenario);
    const d = applyResolutions(m, [ev(1, 'clinician', ESCALATE), ev(2, 'clinician', HOSPITAL)]);
    expect(d.states[AMLODIPINE]).toBe('escalated');
    expect(d.pendingDrugKeys).toContain('amlodipine-tab');
    expect(d.effective.find((r) => r.conflictId === AMLODIPINE)).toMatchObject({ seq: 1, decision: ESCALATE });
    // A refused event does not count as the latest decision: a second clinician decision is refused too.
    const twice = [ev(1, 'clinician', ESCALATE), ev(2, 'clinician', HOSPITAL), ev(3, 'clinician', { type: 'choose', source: 'gp' })];
    expect(applyResolutions(m, twice).states[AMLODIPINE]).toBe('escalated');
    const third = validateResolution(m, twice, { conflictId: AMLODIPINE, decision: HOSPITAL, reasonCode: 'PER_DISPENSING_RECORD', by: { role: 'clinician' }, at: '2026-11-20T09:30:00Z' });
    expect(third).toMatchObject({ ok: false, error: { code: 'NOT_AUTHORISED' } });
    const p = applyResolutions(m, [ev(1, 'clinician', ESCALATE), ev(2, 'pharmacist', HOSPITAL)]);
    expect(p.states[AMLODIPINE]).toBe('resolved');
  });

  // Validates: merge-engine 7.2, 7.5
  it('fails closed on any role but pharmacist after an escalation', () => {
    const nurse = { ...ev(2, 'clinician', HOSPITAL), by: { role: 'nurse' } } as unknown as Resolution;
    expect(escalationProblem({ decision: ESCALATE }, nurse)).toEqual({ code: 'NOT_AUTHORISED', message: 'only a pharmacist can decide an escalated conflict' });
    expect(escalationProblem({ decision: ESCALATE }, ev(2, 'pharmacist', HOSPITAL))).toBeNull();
    expect(escalationProblem({ decision: HOSPITAL }, ev(2, 'clinician', HOSPITAL))).toBeNull();
    expect(escalationProblem({ decision: ESCALATE }, ev(2, 'clinician', ESCALATE))).toBeNull();
    expect(applyResolutions(scenarioMerge(heroScenario), [ev(1, 'clinician', ESCALATE), nurse]).states[AMLODIPINE]).toBe('escalated');
  });

  // Validates: merge-engine 7.2, 7.5, 9.3
  it('an event invalid for its conflict cannot end an escalation: escalate, pharmacist include on a DOSE conflict, clinician choose', () => {
    const m = scenarioMerge(heroScenario);
    const events = [ev(1, 'clinician', ESCALATE), ev(2, 'pharmacist', { type: 'include' }), ev(3, 'clinician', HOSPITAL)];
    const d = applyResolutions(m, events);
    expect(d.states[AMLODIPINE]).toBe('escalated');
    expect(d.entries.map((e) => e.drugKey)).not.toContain('amlodipine-tab');
    expect(d.effective.find((r) => r.conflictId === AMLODIPINE)).toMatchObject({ seq: 1, decision: ESCALATE });
    // The gate reads the same events as the draft: a clinician is still refused, a pharmacist is accepted.
    const ask = (role: Role) => validateResolution(m, events, { conflictId: AMLODIPINE, decision: { type: 'choose', source: 'gp' }, reasonCode: 'PER_DISPENSING_RECORD', by: { role }, at: '2026-11-20T09:30:00Z' });
    expect(ask('clinician')).toEqual({ ok: false, error: { code: 'NOT_AUTHORISED', message: 'only a pharmacist can decide an escalated conflict' } });
    expect(ask('pharmacist').ok).toBe(true);
  });

  // Validates: interop-export 2.2, merge-engine 7.2, 9.3
  it('on import, an event whose decision does not fit the kind in its id cannot end an escalation', () => {
    for (const notForDose of [{ type: 'include' }, { type: 'exclude' }, { type: 'custom', value: 'stopped' }, { type: 'custom', value: { kind: 'prn' } }] as Decision[]) {
      const file = heroCase([ev(1, 'clinician', ESCALATE), ev(2, 'pharmacist', notForDose), ev(3, 'clinician', { type: 'custom', value: { values: [5], unit: 'mg' } })]);
      expect(roundTrip(file), JSON.stringify(notForDose)).toEqual(refused('resolutions[2]'));
    }
    const omission = 'cotrimoxazole-tab::OMISSION' as ConflictId;
    const onOmission = heroCase([ev(1, 'clinician', ESCALATE, omission), ev(2, 'pharmacist', HOSPITAL, omission), ev(3, 'clinician', { type: 'include' }, omission)]);
    expect(roundTrip(onOmission)).toEqual(refused('resolutions[2]'));
    // A decision that fits ends it, as for the app.
    expect(roundTrip(heroCase([ev(1, 'clinician', ESCALATE), ev(2, 'pharmacist', { type: 'custom', value: { values: [5], unit: 'mg' } }), ev(3, 'clinician', HOSPITAL)])).ok).toBe(true);
  });

  // Validates: interop-export 2.2, merge-engine 7.2
  it('on import, choosing a source the file does not hold cannot end an escalation', () => {
    const events = [ev(1, 'clinician', ESCALATE), ev(2, 'pharmacist', { type: 'choose', source: 'nobody' }), ev(3, 'clinician', HOSPITAL)];
    expect(roundTrip(heroCase(events))).toEqual(refused('resolutions[2]'));
  });

  // Validates: merge-engine 7.2, 9.3
  it('known limit: import cannot tell whether a source in the file is a claimant; the draft discards it and fails closed', () => {
    // Three lists: a and b disagree on the dose, c does not list amoxicillin, so c is no claimant of the DOSE conflict.
    const amox = (strength: string) => [{ name: 'Amoxicillin', strength, frequency: 'TDS' }];
    const rawSources = [
      { id: 'a', label: 'A', kind: 'prescriber' as const, asOf: '2026-11-01', items: amox('500 mg') },
      { id: 'b', label: 'B', kind: 'prescriber' as const, asOf: '2026-11-02', items: amox('250 mg') },
      { id: 'c', label: 'C', kind: 'dispenser' as const, asOf: '2026-11-03', items: [] },
    ];
    const dose = 'amoxicillin-cap::DOSE' as ConflictId;
    const events = [ev(1, 'clinician', ESCALATE, dose), ev(2, 'pharmacist', { type: 'choose', source: 'c' }, dose), ev(3, 'clinician', { type: 'choose', source: 'a' }, dose)];
    expect(roundTrip({ ...heroCase(events, []), scenarioId: null, rawSources }).ok).toBe(true);
    const m = mergeSources(rawSources.map((s) => normaliseSourceList(s, formulary).list), null);
    if (!m.ok) throw new Error(m.error.code);
    expect(m.value.conflicts.find((c) => c.id === dose)?.claims.map((c) => c.source)).toEqual(['a', 'b']);
    const d = applyResolutions(m.value, events);
    expect(d.states[dose]).toBe('escalated');
    expect(d.effective.find((r) => r.conflictId === dose)).toMatchObject({ seq: 1, decision: ESCALATE });
  });
});
