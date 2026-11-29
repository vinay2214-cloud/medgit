/**
 * Keyboard and screen-reader pass (submission-polish 2): accessible names that carry the medicine and the conflict
 * kind, a live-region message when a decision or a sign-off is blocked, and a blocked Sign off that stays
 * focusable and exposes its reason. Strings typed by hand from the copy deck (docs/UX_SPEC.md 8).
 *
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ConflictId } from '@core';
import { formulary, scenarioById } from '@ui/data';
import { derive } from '@ui/state/derive';
import { initialState, makeReducer } from '@ui/state/reducer';
import { selectChartRows } from '@ui/state/selectors';
import type { Action, AppState } from '@ui/state/types';
import { CommitPanel, MarkerView } from '@ui/components/Panels';

afterEach(cleanup);

const reducer = makeReducer(formulary);
const run = (actions: Action[], from: AppState = initialState()) => actions.reduce(reducer, from);
function opened(id: string): AppState {
  const s = scenarioById(id);
  if (!s) throw new Error(id);
  return run([{ type: 'LOAD_SCENARIO', scenario: s }]);
}
const AMLODIPINE = 'amlodipine-tab::DOSE' as ConflictId;
const escalate: Action = { type: 'RESOLVE', conflictId: AMLODIPINE, decision: { type: 'escalate' }, reasonCode: 'NEEDS_PHARMACIST_REVIEW', at: '2026-11-20T10:00:00Z' };

describe('submission-polish: blocked outcomes are announced', () => {
  // Validates: submission-polish 2.3
  it('a clinician who selects an escalated difference hears that it waits for a pharmacist', () => {
    const escalated = run([escalate, { type: 'SELECT_CONFLICT', id: 'metformin-tab::FREQUENCY' as ConflictId }], opened('hero'));
    const before = escalated.announcement;
    const s = reducer(escalated, { type: 'SELECT_CONFLICT', id: AMLODIPINE });
    expect(s.announcement?.text).toBe('Waiting for a pharmacist.');
    expect(s.announcement?.id).toBe((before?.id ?? 0) + 1);
    // only the announcement is added: the selection changes as before, nothing is decided or committed
    expect({ ...s, announcement: null }).toEqual({ ...escalated, announcement: null, ui: { ...escalated.ui, selectedConflictId: AMLODIPINE } });
    expect(s.resolutions).toBe(escalated.resolutions);
    expect(s.history).toBe(escalated.history);
    // selecting it again announces again (a new id)
    const again = reducer(s, { type: 'SELECT_CONFLICT', id: AMLODIPINE });
    expect(again.announcement).toEqual({ id: (s.announcement?.id ?? 0) + 1, text: 'Waiting for a pharmacist.' });
  });

  // Validates: submission-polish 2.3
  it('nothing extra is announced for a pharmacist, or for a difference that is not escalated', () => {
    const escalated = run([escalate], opened('hero'));
    const pharmacist = run([{ type: 'SET_ROLE', role: 'pharmacist' }], escalated);
    expect(reducer(pharmacist, { type: 'SELECT_CONFLICT', id: AMLODIPINE }).announcement).toEqual(pharmacist.announcement);
    expect(reducer(escalated, { type: 'SELECT_CONFLICT', id: 'metformin-tab::FREQUENCY' as ConflictId }).announcement).toEqual(escalated.announcement);
    expect(reducer(escalated, { type: 'SELECT_CONFLICT', id: null }).announcement).toEqual(escalated.announcement);
  });

  // Validates: submission-polish 2.3, review-ui 2.4, 14.5
  it('a sign-off attempted while differences remain is refused with the copy-deck error, and history is unchanged', () => {
    const s = opened('hero');
    const after = reducer(s, { type: 'COMMIT', at: '2026-11-20T10:00:00Z' });
    expect(after.history).toBe(s.history);
    expect(after.lastError).toEqual({ code: 'UNRESOLVED_CONFLICTS', where: 'commit' });
    const base = { escalatedOnly: false, message: '', role: 'clinician' as const, lastCommit: null, sticky: false, onMessage: () => undefined, onCommit: () => undefined };
    render(<CommitPanel {...base} pendingCount={6} canCommit={false} error={after.lastError} />);
    expect(screen.getByRole('alert').textContent).toBe('Decide every difference before signing off.');
  });

  // Validates: submission-polish 2.3, review-ui 2.4
  it('with a message written and one difference still open, the sign-off is still refused', () => {
    const hero = scenarioById('hero');
    if (!hero) throw new Error();
    const steps = hero.demoScript.slice(0, -1);
    let s = opened('hero');
    steps.forEach((step, i) => {
      s = reducer(s, { type: 'SET_ROLE', role: step.role });
      s = reducer(s, { type: 'RESOLVE', conflictId: step.conflictId as ConflictId, decision: step.decision, reasonCode: step.reasonCode, at: `2026-11-20T09:${10 + i}:00Z` });
      expect(s.lastError, step.conflictId).toBeNull();
    });
    s = reducer(s, { type: 'SET_COMMIT_MESSAGE', text: 'Reconcile medicines at discharge' });
    expect(derive(s).draft?.canCommit).toBe(false);
    const after = reducer(s, { type: 'COMMIT', at: '2026-11-20T10:00:00Z' });
    expect(after.history).toBe(s.history);
    expect(after.resolutions).toBe(s.resolutions);
    expect(after.lastError).toEqual({ code: 'UNRESOLVED_CONFLICTS', where: 'commit' });
  });
});

describe('submission-polish: blocked Sign off exposes its reason', () => {
  const base = { escalatedOnly: false, message: '', role: 'clinician' as const, error: null, lastCommit: null, onMessage: () => undefined };

  for (const sticky of [false, true]) {
    // Validates: submission-polish 2.4, review-ui 8.1
    it(`while blocked it stays focusable, is aria-disabled and described by the reason (sticky: ${sticky})`, () => {
      const onCommit = vi.fn();
      render(<CommitPanel {...base} sticky={sticky} pendingCount={3} canCommit={false} onCommit={onCommit} />);
      const button = screen.getByTestId('sign-off') as HTMLButtonElement;
      expect(button.disabled).toBe(false);
      expect(button.getAttribute('aria-disabled')).toBe('true');
      const ids = (button.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
      expect(ids.map((id) => document.getElementById(id)?.textContent)).toEqual(['Resolve 3 more differences to sign off.']);
      button.focus();
      expect(document.activeElement).toBe(button);
      // activating it asks the reducer, which refuses (review-ui 2.4) and the panel shows the alert
      fireEvent.click(button);
      expect(onCommit).toHaveBeenCalledTimes(1);
    });
  }

  // Validates: submission-polish 2.4, review-ui 8.2
  it('once everything is decided it is a plain enabled button with no blocked reason', () => {
    render(<CommitPanel {...base} sticky={false} pendingCount={0} canCommit onCommit={() => undefined} />);
    const button = screen.getByTestId('sign-off') as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(button.hasAttribute('aria-disabled')).toBe(false);
    expect(button.hasAttribute('aria-describedby')).toBe(false);
    expect(screen.queryByTestId('commit-disabled-reason')).toBeNull();
  });
});

describe('submission-polish: every conflict has a name with the medicine and the kind', () => {
  // Validates: submission-polish 2.2
  it.each(['hero', 'messy', 'route-form'])('marker blocks in %s', (id) => {
    const s = opened(id);
    const d = derive(s);
    if (!d.merge || !d.draft) throw new Error(id);
    const names = Object.fromEntries(selectChartRows(s, d).map((r) => [r.drugKey, r.displayName]));
    render(<MarkerView conflicts={d.merge.conflicts} states={d.draft.states} selectedId={null} onSelect={() => undefined} names={names} />);
    const kindWords: Record<string, string> = { OMISSION: 'Not on every list', DOSE: 'Dose', FREQUENCY: 'Frequency', STATUS: 'Status', FORM: 'Form', ROUTE: 'Route' };
    for (const c of d.merge.conflicts) {
      const name = screen.getByTestId(`marker-${c.id}`).textContent ?? '';
      const display = names[c.drugKey];
      expect(display, c.id).toBeTruthy();
      expect(name.startsWith(`${display}. `), `${c.id}: ${name}`).toBe(true);
      expect(name, c.id).toContain(kindWords[c.kind]);
    }
  });
});
