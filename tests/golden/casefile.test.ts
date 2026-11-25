import { describe, expect, it } from 'vitest';
import routeForm from '../../data/scenarios/route-form.json';
import { applyResolutions, commitDraft, exportCaseFile, fixedClock, importCaseFile, mergeSources, normaliseSourceList, verifyChain, type CaseState, type RawItem } from '@core';
import { formulary, heroAfterCommit, heroScenario, scenarioHistory, scenarios } from '../helpers/data';

function heroState(): CaseState {
  const { history } = heroAfterCommit();
  return {
    scenarioId: 'hero',
    patient: heroScenario.patient,
    syntheticNotice: heroScenario.syntheticNotice,
    rawSources: heroScenario.sources,
    history,
    resolutions: [],
  };
}

describe('golden: case file', () => {
  // Validates: interop-export 1.1, 1.2, 2.1
  it('exports the hero state with schema, key order and notice, and imports it back equal', () => {
    const state = heroState();
    const text = exportCaseFile(state, fixedClock('2026-11-20T10:05:00Z'));
    const parsed = JSON.parse(text) as Record<string, unknown>;
    expect(Object.keys(parsed)).toEqual(['schema', 'syntheticNotice', 'exportedAt', 'scenarioId', 'patient', 'sources', 'history', 'resolutions']);
    expect(parsed.schema).toBe('medgit.case/1');
    expect(String(parsed.syntheticNotice)).toContain('SYNTHETIC DATA');
    expect(parsed.exportedAt).toBe('2026-11-20T10:05:00Z');
    expect(text.startsWith('{\n  "schema"')).toBe(true);
    expect(importCaseFile(text)).toEqual({ ok: true, value: state });
  });

  // Validates: interop-export 1.1, 2.1
  it('wraps each scenario as a case state and round-trips it', () => {
    for (const sc of scenarios) {
      const state: CaseState = {
        scenarioId: sc.id,
        patient: sc.patient,
        syntheticNotice: sc.syntheticNotice,
        rawSources: sc.sources,
        history: scenarioHistory(sc),
        resolutions: [],
      };
      expect(importCaseFile(exportCaseFile(state, fixedClock('2026-11-20T10:00:00Z')))).toEqual({ ok: true, value: state });
    }
  });

  // Validates: interop-export 1.1, route-form-compare 1.6
  it('a commit whose entries carry the new form and route flags round-trips and still verifies', () => {
    // Both sources say the same, so every medicine is agreed and the commit needs no decision.
    const items = [
      { name: 'Amoxicillin', form: 'tablet', strength: '500 mg', frequency: 'TDS' }, // formulary: capsule
      { name: 'Metformin', form: 'effervescent', strength: '500 mg', frequency: 'BD' }, // unreadable form
      { name: 'Omeprazole', route: 'inhaled', strength: '20 mg', frequency: 'OD' }, // formulary: oral
      { name: 'Salbutamol inhaler', route: 'nasal', strength: '100 mcg', frequency: 'PRN' }, // unreadable route
    ];
    const raw = [
      { id: 'gp', label: 'GP record', kind: 'prescriber' as const, asOf: '2026-11-12', items },
      { id: 'hospital', label: 'Hospital discharge list', kind: 'prescriber' as const, asOf: '2026-11-18', items },
    ];
    const m = mergeSources(raw.map((s) => normaliseSourceList(s, formulary).list), null);
    if (!m.ok) throw new Error(m.error.code);
    const c = commitDraft({ merge: m.value, draft: applyResolutions(m.value, []), parent: null, message: 'Flags', author: { role: 'pharmacist' }, clock: fixedClock('2026-11-20T10:00:00Z') });
    if (!c.ok) throw new Error(c.error.code);
    expect([...new Set(c.value.entries.flatMap((e) => e.flags))].sort()).toEqual(['FORM_NOT_IN_FORMULARY', 'ROUTE_NOT_IN_FORMULARY', 'UNPARSED_FORM', 'UNPARSED_ROUTE']);
    // Tripwire for route-form-compare task 6: this commit carries the new flags but no form or route values,
    // because the merge does not copy them yet. When task 6 keeps them, this test fails until entryOut and
    // medEntry carry form and route (task 9). Do not weaken it then.
    // Raw items without route: the case file carries raw route only from task 9 (route-form-compare 5.3).
    const withoutRoute = (i: RawItem): RawItem => Object.fromEntries(Object.entries(i).filter(([k]) => k !== 'route')) as unknown as RawItem;
    const rawSources = raw.map((s) => ({ ...s, items: s.items.map(withoutRoute) }));
    const state: CaseState = { scenarioId: 'flags', patient: heroScenario.patient, syntheticNotice: heroScenario.syntheticNotice, rawSources, history: [c.value], resolutions: [] };
    const back = importCaseFile(exportCaseFile(state, fixedClock('2026-11-20T10:05:00Z')));
    expect(back).toEqual({ ok: true, value: state });
    if (back.ok) expect(verifyChain(back.value.history)).toEqual({ ok: true, value: true });
  });

  // Validates: interop-export 1.1
  it('guard until route-form-compare task 9: no scenario prior commit states a form or route', () => {
    // replayPriorCommits stores form and route on entries since task 5, but the case file carries them only
    // from task 9, so a prior commit with either would fail verifyChain after a case-file round trip.
    for (const s of [...scenarios, routeForm as unknown as { id: string; priorCommits: { items: RawItem[] }[] }]) {
      for (const p of s.priorCommits) for (const i of p.items) expect('form' in i || 'route' in i, s.id).toBe(false);
    }
  });

  // Validates: interop-export 2.5
  it('a tampered commit still imports, but verifyChain then fails at that commit', () => {
    const text = exportCaseFile(heroState(), fixedClock('2026-11-20T10:05:00Z'));
    const file = JSON.parse(text) as { history: { message: string }[] };
    const second = file.history[1];
    if (!second) throw new Error('expected a second commit');
    second.message = 'Edited after sign-off';
    const r = importCaseFile(JSON.stringify(file));
    expect(r.ok).toBe(true);
    if (r.ok) expect(verifyChain(r.value.history)).toEqual({ ok: false, error: { code: 'CHAIN_BROKEN', index: 1 } });
  });
});
