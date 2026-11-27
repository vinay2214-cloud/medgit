/**
 * The polite live region announces the same "to decide" count the counter shows: conflicts in state open only.
 * An escalated conflict is counted under "escalated", not "to decide" (review-ui 3.2).
 */
import { describe, expect, it } from 'vitest';
import { exportCaseFile, fixedClock, importCaseFile, type ConflictId } from '@core';
import { formulary, scenarioById } from '@ui/data';
import { derive } from '@ui/state/derive';
import { initialState, makeReducer } from '@ui/state/reducer';
import { selectCounters } from '@ui/state/selectors';
import type { Action, AppState } from '@ui/state/types';

const reducer = makeReducer(formulary);
const run = (actions: Action[], from: AppState = initialState()) => actions.reduce(reducer, from);
const scenario = (id: string) => {
  const s = scenarioById(id);
  if (!s) throw new Error(id);
  return s;
};
const resolve = (conflictId: string, decision: Extract<Action, { type: 'RESOLVE' }>['decision'], reasonCode: Extract<Action, { type: 'RESOLVE' }>['reasonCode'], at: string): Action => ({
  type: 'RESOLVE',
  conflictId: conflictId as ConflictId,
  decision,
  reasonCode,
  at,
});
/** The number in "... N to decide." */
const announced = (s: AppState) => Number(/(\d+) to decide\.$/.exec(s.announcement?.text ?? '')?.[1] ?? NaN);
const counter = (s: AppState) => selectCounters(derive(s)).toDecide;

describe('review-ui: the announced count equals the counter', () => {
  // Validates: review-ui 3.2, 3.3, 14.5
  it('after an escalation and after the next decision, on Dosage form and route', () => {
    const opened = run([{ type: 'LOAD_SCENARIO', scenario: scenario('route-form') }]);
    expect(announced(opened)).toBe(5);
    const escalated = reducer(opened, resolve('omeprazole-cap::ROUTE', { type: 'escalate' }, 'NEEDS_PHARMACIST_REVIEW', '2026-11-20T10:00:00Z'));
    expect(selectCounters(derive(escalated))).toMatchObject({ toDecide: 4, escalated: 1 });
    expect(escalated.announcement?.text).toMatch(/: escalated to a pharmacist\. 4 to decide\.$/);
    const decided = reducer(escalated, resolve('salbutamol-inhaler::ROUTE', { type: 'choose', source: 'gp' }, 'CLINICAL_JUDGEMENT', '2026-11-20T10:01:00Z'));
    expect(decided.announcement?.text).toMatch(/: Route decided\. 3 to decide\.$/);
    expect(announced(decided)).toBe(counter(decided));
  });

  // Validates: review-ui 3.2, 3.3, 14.5
  it('when a case file with an escalated difference is opened', () => {
    const escalated = run([
      { type: 'LOAD_SCENARIO', scenario: scenario('hero') },
      resolve('amlodipine-tab::DOSE', { type: 'escalate' }, 'NEEDS_PHARMACIST_REVIEW', '2026-11-20T10:00:00Z'),
    ]);
    const text = exportCaseFile(
      { scenarioId: escalated.scenarioId, patient: escalated.patient ?? { label: '', age: 0, sex: '' }, syntheticNotice: escalated.syntheticNotice ?? '', rawSources: escalated.rawSources, history: escalated.history, resolutions: escalated.resolutions },
      fixedClock('2026-11-20T10:05:00Z'),
    );
    const imported = importCaseFile(text);
    if (!imported.ok) throw new Error(imported.error.message);
    const s = reducer(initialState(), { type: 'IMPORT_CASEFILE', state: imported.value });
    expect(selectCounters(derive(s))).toMatchObject({ toDecide: 5, escalated: 1 });
    expect(announced(s)).toBe(5);
  });

  // Validates: review-ui 3.3, 14.5
  it('at every step of the hero demo script', () => {
    let s = run([{ type: 'LOAD_SCENARIO', scenario: scenario('hero') }]);
    expect(announced(s)).toBe(counter(s));
    scenario('hero').demoScript.forEach((step, i) => {
      s = reducer(s, { type: 'SET_ROLE', role: step.role });
      s = reducer(s, resolve(step.conflictId, step.decision, step.reasonCode, `2026-11-20T09:${10 + i}:00Z`));
      expect(s.lastError).toBeNull();
      expect(announced(s), step.conflictId).toBe(counter(s));
    });
  });
});
