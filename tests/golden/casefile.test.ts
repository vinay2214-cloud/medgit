import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyResolutions,
  commitDraft,
  exportCaseFile,
  fixedClock,
  formatFormRoute,
  importCaseFile,
  mergeSources,
  normaliseSourceList,
  replayPriorCommits,
  validateResolution,
  verifyChain,
  type CaseState,
  type PriorCommit,
  type RawItem,
  type RawSourceList,
  type Resolution,
} from '@core';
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

  // Round-trip tripwire (step 6a). Must stay green at every commit from now on; never weaken it.
  // Validates: interop-export 1.1, route-form-compare 1.6, 2.3, 5.3
  it('a history whose entries carry form, route and the new flags round-trips with the same ids and verifies', () => {
    // Prior commits: replayPriorCommits stores the form and route read from each item.
    const prior: PriorCommit[] = [
      { message: 'Prior list', author: { role: 'clinician' }, at: '2026-11-01T09:00:00Z', items: [
        { name: 'Metformin', form: 'tab', route: 'PO', strength: '500 mg', frequency: 'BD' }, // tablet, oral
        { name: 'Atorvastatin', strength: '20 mg', frequency: 'OD' }, // nothing stated
        { name: 'Salbutamol inhaler', form: 'MDI', route: 'oral', strength: '100 mcg', frequency: 'PRN' }, // ROUTE_NOT_IN_FORMULARY
      ] },
      { message: 'Prior list 2', author: { role: 'pharmacist', name: 'Demo Pharmacist' }, at: '2026-11-05T09:00:00Z', items: [
        { name: 'Amoxicillin', form: 'tablet', strength: '500 mg', frequency: 'TDS' }, // FORM_NOT_IN_FORMULARY
        { name: 'Omeprazole', route: 'by mouth', strength: '20 mg', frequency: 'OD' }, // route only
      ] },
    ];
    // Head commit: both sources say the same, so every medicine is agreed and no decision is needed.
    const items: RawItem[] = [
      { name: 'Amoxicillin', form: 'tablet', strength: '500 mg', frequency: 'TDS' }, // formulary: capsule
      { name: 'Metformin', form: 'effervescent', strength: '500 mg', frequency: 'BD' }, // unreadable form
      { name: 'Omeprazole', route: 'inhaled', strength: '20 mg', frequency: 'OD' }, // formulary: oral
      { name: 'Salbutamol inhaler', route: 'nasal', strength: '100 mcg', frequency: 'PRN' }, // unreadable route
    ];
    const rawSources: RawSourceList[] = [
      { id: 'gp', label: 'GP record', kind: 'prescriber', asOf: '2026-11-12', items },
      { id: 'hospital', label: 'Hospital discharge list', kind: 'prescriber', asOf: '2026-11-18', items },
    ];
    const replayed = replayPriorCommits(prior, formulary);
    const m = mergeSources(rawSources.map((s) => normaliseSourceList(s, formulary).list), replayed[replayed.length - 1] ?? null);
    if (!m.ok) throw new Error(m.error.code);
    const c = commitDraft({ merge: m.value, draft: applyResolutions(m.value, []), parent: replayed[replayed.length - 1] ?? null, message: 'Flags', author: { role: 'pharmacist' }, clock: fixedClock('2026-11-20T10:00:00Z') });
    if (!c.ok) throw new Error(c.error.code);
    const history = [...replayed, c.value];
    expect(verifyChain(history)).toEqual({ ok: true, value: true });
    expect([...new Set(c.value.entries.flatMap((e) => e.flags))].sort()).toEqual(['FORM_NOT_IN_FORMULARY', 'ROUTE_NOT_IN_FORMULARY', 'UNPARSED_FORM', 'UNPARSED_ROUTE']);
    // Hand-typed form-route summaries of the replayed commits (section 2a): absent stays absent.
    expect(history.slice(0, 2).map((h) => Object.fromEntries(h.entries.map((e) => [e.drugKey, formatFormRoute(e)])))).toEqual([
      { 'atorvastatin-tab': 'null|null', 'metformin-tab': 'tablet|oral', 'salbutamol-inhaler': 'inhaler|oral' },
      { 'amoxicillin-cap': 'tablet|null', 'omeprazole-cap': 'null|oral' },
    ]);

    const state: CaseState = { scenarioId: 'flags', patient: heroScenario.patient, syntheticNotice: heroScenario.syntheticNotice, rawSources, history, resolutions: [] };
    const text = exportCaseFile(state, fixedClock('2026-11-20T10:05:00Z'));
    const back = importCaseFile(text);
    expect(back).toEqual({ ok: true, value: state });
    if (!back.ok) return;
    expect(back.value.history.map((h) => h.id)).toEqual(history.map((h) => h.id));
    expect(verifyChain(back.value.history)).toEqual({ ok: true, value: true });
    expect(exportCaseFile(back.value, fixedClock('2026-11-20T10:05:00Z'))).toBe(text);
    // Not stated is an absent key in the file: no null, no empty string, no key at all.
    const file = JSON.parse(text) as { history: { entries: Record<string, unknown>[] }[]; sources: { items: Record<string, unknown>[] }[] };
    const atorvastatin = file.history[0]?.entries.find((e) => e.drugKey === 'atorvastatin-tab');
    expect(atorvastatin && ('form' in atorvastatin || 'route' in atorvastatin)).toBe(false);
    expect(text).not.toMatch(/"(form|route)": (null|"")/);
    expect(file.sources[0]?.items.map((i) => i.route ?? '-')).toEqual(['-', '-', 'inhaled', 'nasal']);
  });

  // Validates: interop-export 1.1, route-form-compare 5.3, 4.1, 4.2
  it('working resolutions on FORM and ROUTE conflicts round-trip: escalation, choose and custom', () => {
    const sc = scenarios.find((s) => s.id === 'route-form');
    if (!sc) throw new Error('route-form scenario missing');
    const m = mergeSources(sc.sources.map((s) => normaliseSourceList(s, formulary).list), null);
    if (!m.ok) throw new Error(m.error.code);
    const resolutions: Resolution[] = [];
    const steps: [Resolution['conflictId'], Resolution['decision'], 'clinician' | 'pharmacist'][] = [
      ['amoxicillin-cap::FORM', { type: 'escalate' }, 'clinician'],
      ['salbutamol-inhaler::ROUTE', { type: 'escalate' }, 'clinician'],
      ['amoxicillin-cap::FORM', { type: 'custom', value: 'oral-suspension' }, 'pharmacist'],
      ['salbutamol-inhaler::ROUTE', { type: 'choose', source: 'pharmacy' }, 'pharmacist'],
      ['omeprazole-cap::ROUTE', { type: 'custom', value: 'sublingual' }, 'clinician'],
      ['paracetamol-tab::FORM', { type: 'choose', source: 'gp' }, 'clinician'],
    ];
    for (const [conflictId, decision, role] of steps) {
      const reasonCode = decision.type === 'escalate' ? 'NEEDS_PHARMACIST_REVIEW' : 'PER_DISPENSING_RECORD';
      const r = validateResolution(m.value, resolutions, { conflictId, decision, reasonCode, note: 'Check the form.', by: { role, name: 'Demo' }, at: '2026-11-20T09:00:00Z' });
      if (!r.ok) throw new Error(`${conflictId}: ${r.error.code}`);
      resolutions.push(r.value);
    }
    const state: CaseState = { scenarioId: sc.id, patient: sc.patient, syntheticNotice: sc.syntheticNotice, rawSources: sc.sources, history: [], resolutions };
    const text = exportCaseFile(state, fixedClock('2026-11-20T10:05:00Z'));
    expect(importCaseFile(text)).toEqual({ ok: true, value: state });
    const bad = text.replace('"amoxicillin-cap::FORM"', '"amoxicillin-cap::SHAPE"');
    expect(importCaseFile(bad)).toEqual({ ok: false, error: { code: 'CASEFILE_INVALID', message: 'resolutions[0].conflictId is not valid' } });
    // A custom word is read exactly as written: no case folding, no synonym, no padding.
    for (const word of ['Oral-suspension', 'suspension', ' sublingual', 'sl', 'nasal', '']) {
      const forged = text.replace('"value": "oral-suspension"', `"value": ${JSON.stringify(word)}`).replace('"value": "sublingual"', `"value": ${JSON.stringify(word)}`);
      expect(importCaseFile(forged), word).toEqual({ ok: false, error: { code: 'CASEFILE_INVALID', message: 'resolutions[2].decision.value is not valid' } });
    }
  });

  // Validates: route-form-compare 5.4
  it('import keeps form and route absent when absent, and rejects an entry form or route that is not a vocabulary word', () => {
    const base = JSON.parse(exportCaseFile(heroState(), fixedClock('2026-11-20T10:05:00Z'))) as { history: { entries: Record<string, unknown>[] }[]; sources: { items: Record<string, unknown>[] }[] };
    const withEntry = (patch: Record<string, unknown>) => {
      const f = structuredClone(base);
      Object.assign(f.history[0]?.entries[0] ?? {}, patch);
      return importCaseFile(JSON.stringify(f));
    };
    // Not repaired: no case folding, no trimming, no synonym, no word from the other vocabulary.
    const bad = [
      ['form', null], ['form', ''], ['form', 'Tablet'], ['form', 'tab'], ['form', ' tablet'], ['form', 'eye drops'], ['form', 'oral'], ['form', 7],
      ['route', null], ['route', 'PO'], ['route', 'by mouth'], ['route', 'Oral'], ['route', ' oral '], ['route', 'tablet'], ['route', true],
    ] as const;
    for (const [field, value] of bad) {
      const r = withEntry({ [field]: value });
      expect(r, `${field} ${String(value)}`).toEqual({ ok: false, error: { code: 'CASEFILE_INVALID', message: `history[0].entries[0].${field} is not valid` } });
    }
    const ok = withEntry({ form: 'oral-solution', route: 'subcutaneous' });
    expect(ok.ok && ok.value.history[0]?.entries[0]).toMatchObject({ form: 'oral-solution', route: 'subcutaneous' });
    const plain = importCaseFile(JSON.stringify(base));
    expect(plain.ok && plain.value.history.every((h) => h.entries.every((e) => !('form' in e) && !('route' in e)))).toBe(true);
  });

  // Validates: route-form-compare 5.3, 5.4
  it('import keeps a raw route as written, keeps it absent when absent, and rejects a raw route that is not a string', () => {
    const base = JSON.parse(exportCaseFile(heroState(), fixedClock('2026-11-20T10:05:00Z'))) as { sources: { items: Record<string, unknown>[] }[] };
    const withItem = (patch: Record<string, unknown>) => {
      const f = structuredClone(base);
      Object.assign(f.sources[0]?.items[0] ?? {}, patch);
      return importCaseFile(JSON.stringify(f));
    };
    for (const route of ['per os', 'не oral', '', '  PO  ']) {
      const r = withItem({ route });
      expect(r.ok && r.value.rawSources[0]?.items[0]?.route, route).toBe(route);
    }
    for (const route of [null, 1, ['oral'], { code: 'oral' }]) {
      expect(withItem({ route }), JSON.stringify(route)).toEqual({ ok: false, error: { code: 'CASEFILE_INVALID', message: 'sources[0].items[0].route is not a string' } });
    }
    expect(withItem({ route: 'x'.repeat(2001) })).toEqual({ ok: false, error: { code: 'CASEFILE_INVALID', message: 'sources[0].items[0].route is too long' } });
    const plain = importCaseFile(JSON.stringify(base));
    expect(plain.ok && plain.value.rawSources.every((s) => s.items.every((i) => !('route' in i)))).toBe(true);
  });

  // Validates: route-form-compare 5.4, 2.3, 2.4
  it('the legacy hero case file imports, its chain verifies with the recorded ids, and re-exports byte for byte', () => {
    const text = readFileSync(new URL('../fixtures/casefile-legacy-hero.json', import.meta.url), 'utf8');
    const r = importCaseFile(text);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // Ids recorded in docs/KIRO_LOG.md when the fixture was made (task 2, before any code change).
    expect(r.value.history.map((c) => c.id)).toEqual([
      '1602990f7cb139dd270d9cd38fda24ef9efe73ee217cdd60ffa52149036bae70',
      '362a0ac8c5b419403478830812f6d8c7ad58689b0c521f7a02df721026a2fb73',
      '7d996ca5000ef80bc93df6070c59b9a475a737ee8cfcd3211f19ade340b3fa31',
    ]);
    expect(verifyChain(r.value.history)).toEqual({ ok: true, value: true });
    for (const c of r.value.history) for (const e of c.entries) expect('form' in e || 'route' in e).toBe(false);
    // A legacy export adds no key: re-exporting with the fixture's own time gives the same text.
    expect(exportCaseFile(r.value, fixedClock('2026-11-20T10:00:00Z'))).toBe(text.replace(/\n$/, ''));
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
