/**
 * The decided form and route on the sign-off screens: the Reconciled list lines and the History List lines
 * (with and without "Last changed"). Rule (review-ui 7.1, 9.3): the words show when the entry states a form or
 * route, or the medicine had (Reconciled list) or the commit decided (History List) a FORM or ROUTE conflict;
 * each absent word reads "Not stated". Expected words typed by hand from MERGE_SEMANTICS 8a and the copy deck
 * (form.*, route.*, cell.notStated, kind.FORM, kind.ROUTE).
 *
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ConflictId, Decision, ReasonCode } from '@core';
import { formulary, scenarioById } from '@ui/data';
import { derive } from '@ui/state/derive';
import { initialState, makeReducer } from '@ui/state/reducer';
import { selectMergedLines } from '@ui/state/selectors';
import { StoreProvider } from '@ui/state/store';
import type { Action, AppState } from '@ui/state/types';
import { MergedList } from '@ui/components/Panels';
import { HistoryView } from '@ui/views/HistoryView';

afterEach(cleanup);

const reducer = makeReducer(formulary);
const AT = '2026-11-20T10:00:00Z';

function load(id: string, actions: Action[] = []): AppState {
  const sc = scenarioById(id);
  if (!sc) throw new Error(`no scenario ${id}`);
  return [{ type: 'LOAD_SCENARIO', scenario: sc } as Action, ...actions].reduce(reducer, initialState());
}

const resolve = (id: string, decision: Decision, reasonCode: ReasonCode = 'CLINICAL_JUDGEMENT'): Action => ({ type: 'RESOLVE', conflictId: id as ConflictId, decision, reasonCode, at: AT });
const commit = (message: string): Action[] => [{ type: 'SET_COMMIT_MESSAGE', text: message }, { type: 'COMMIT', at: AT }];

/** Case A: amoxicillin decided to the pharmacy's "not stated" form, the others to a stated word. */
const CASE_A: Action[] = [
  resolve('amoxicillin-cap::FORM', { type: 'choose', source: 'pharmacy' }, 'PER_DISPENSING_RECORD'),
  resolve('omeprazole-cap::ROUTE', { type: 'choose', source: 'hospital' }, 'PER_DISCHARGE_SUMMARY'),
  resolve('paracetamol-tab::OMISSION', { type: 'include' }, 'PER_DISCHARGE_SUMMARY'),
  resolve('paracetamol-tab::FORM', { type: 'choose', source: 'hospital' }, 'PER_DISCHARGE_SUMMARY'),
  resolve('salbutamol-inhaler::ROUTE', { type: 'choose', source: 'gp' }, 'VERIFIED_WITH_PRESCRIBER'),
];

/** Case B: a stated capsule, a typed route, and paracetamol left off. */
const CASE_B: Action[] = [
  resolve('amoxicillin-cap::FORM', { type: 'choose', source: 'hospital' }),
  resolve('omeprazole-cap::ROUTE', { type: 'custom', value: 'sublingual' }),
  resolve('paracetamol-tab::OMISSION', { type: 'exclude' }),
  resolve('salbutamol-inhaler::ROUTE', { type: 'choose', source: 'pharmacy' }),
];

/** The visible words of a form-route element, or null when the line has none. */
function words(testId: string): string | null {
  const el = screen.queryByTestId(testId);
  if (!el) return null;
  return [...el.querySelectorAll('[data-field]')].map((e) => e.textContent).join(', ');
}

function renderMerged(s: AppState) {
  expect(s.lastError).toBeNull();
  render(<MergedList view={selectMergedLines(derive(s))} />);
}

function renderHistoryList(s: AppState, lastChanged = false) {
  render(
    <StoreProvider initial={{ ...s, view: 'history' }}>
      <HistoryView />
    </StoreProvider>,
  );
  fireEvent.mouseDown(screen.getByTestId('tab-list'), { button: 0 });
  if (lastChanged) fireEvent.click(screen.getByTestId('toggle-last-changed'));
}

// drugKey, case A words, case B words (null: no form-route words on the line; undefined: not on the list)
const TABLE = [
  ['amoxicillin-cap', 'Not stated, Not stated', 'Capsule, Not stated'],
  ['atorvastatin-tab', null, null],
  ['metformin-tab', 'Tablet, Oral', 'Tablet, Oral'],
  ['omeprazole-cap', 'Not stated, Oral', 'Not stated, Sublingual'],
  ['paracetamol-tab', 'Tablet, Not stated', undefined],
  ['prednisolone-tab', null, null],
  ['salbutamol-inhaler', 'Inhaler, Inhaled', 'Inhaler, Oral'],
] as const;

describe('review-ui: form and route on the Reconciled list', () => {
  // Validates: review-ui 7.1
  it.each(TABLE)('%s shows %j (case A) and %j (case B)', (drugKey, a, b) => {
    renderMerged(load('route-form', CASE_A));
    expect(screen.getByTestId(`merged-line-${drugKey}`)).toBeTruthy();
    expect(words(`merged-formroute-${drugKey}`)).toBe(a);
    cleanup();
    renderMerged(load('route-form', CASE_B));
    if (b === undefined) expect(screen.queryByTestId(`merged-line-${drugKey}`)).toBeNull();
    else expect(words(`merged-formroute-${drugKey}`)).toBe(b);
  });

  // Validates: review-ui 7.1
  it('the words sit on the line itself, are named by field for screen readers, and "Not stated" is italic', () => {
    renderMerged(load('route-form', CASE_A));
    const amox = screen.getByTestId('merged-line-amoxicillin-cap');
    expect(amox.textContent).toContain('Form Not stated, Route Not stated');
    expect(screen.getByTestId('merged-line-metformin-tab').textContent).toContain('Form Tablet, Route Oral');
    expect(amox.querySelector('[data-field="form"]')?.className).toContain('italic');
    // quiet: the small size survives (tailwind-merge once dropped `text-small` next to `text-ink-muted`)
    expect(screen.getByTestId('merged-formroute-amoxicillin-cap').className.split(' ')).toEqual(expect.arrayContaining(['text-small', 'text-ink-muted']));
    expect(screen.getByTestId('merged-line-metformin-tab').querySelector('[data-field="form"]')?.className).not.toContain('italic');
  });

  // Validates: review-ui 7.1, 7.2
  it('an agreed medicine shows its words before any decision, and a waiting medicine shows no value at all', () => {
    renderMerged(load('route-form'));
    expect(words('merged-formroute-metformin-tab')).toBe('Tablet, Oral');
    expect(screen.getByTestId('merged-waiting-amoxicillin-cap').textContent).not.toMatch(/Capsule|Tablet|Not stated/);
  });

  // Validates: review-ui 7.1
  it('Hero states no form or route and has no form or route conflict, so no line gains words', () => {
    const hero = scenarioById('hero');
    if (!hero) throw new Error('no hero');
    const demo = hero.demoScript.flatMap((st): Action[] => [{ type: 'SET_ROLE', role: st.role }, resolve(st.conflictId, st.decision, st.reasonCode)]);
    renderMerged(load('hero', demo));
    expect(screen.getAllByTestId(/^merged-line-/)).toHaveLength(9);
    expect(screen.queryAllByTestId(/^merged-formroute-/)).toEqual([]);
  });
});

describe('review-ui: form and route on the History List and "Last changed" lines', () => {
  // Validates: review-ui 9.3
  it.each(TABLE)('%s shows %j (case A) and %j (case B) in the signed-off list', (drugKey, a, b) => {
    renderHistoryList(load('route-form', [...CASE_A, ...commit('Case A')]));
    expect(screen.getByTestId(`list-line-${drugKey}`)).toBeTruthy();
    expect(words(`list-formroute-${drugKey}`)).toBe(a);
    cleanup();
    renderHistoryList(load('route-form', [...CASE_B, ...commit('Case B')]));
    if (b === undefined) expect(screen.queryByTestId(`list-line-${drugKey}`)).toBeNull();
    else expect(words(`list-formroute-${drugKey}`)).toBe(b);
  });

  // Validates: review-ui 9.3, 9.4
  it('with "Last changed" on, each line keeps its words and adds the blame text', () => {
    renderHistoryList(load('route-form', [...CASE_A, ...commit('Case A')]), true);
    expect(words('list-formroute-amoxicillin-cap')).toBe('Not stated, Not stated');
    expect(words('list-formroute-salbutamol-inhaler')).toBe('Inhaler, Inhaled');
    expect(screen.getByTestId('blame-amoxicillin-cap').textContent).toContain('Decided in');
    expect(screen.getByTestId('list-line-amoxicillin-cap').textContent).toContain('Form Not stated, Route Not stated');
    expect(words('list-formroute-atorvastatin-tab')).toBeNull();
  });

  // Validates: review-ui 9.3, 16.2
  it('the Changes tab labels each changed field with its copy-deck word (history.field.*)', () => {
    const second: Action[] = [
      resolve('amoxicillin-cap::FORM', { type: 'choose', source: 'gp' }, 'VERIFIED_WITH_PRESCRIBER'),
      resolve('omeprazole-cap::ROUTE', { type: 'choose', source: 'gp' }, 'VERIFIED_WITH_PRESCRIBER'),
    ];
    render(
      <StoreProvider initial={{ ...load('route-form', [...CASE_B, ...commit('First'), ...second, ...commit('Second')]), view: 'history' }}>
        <HistoryView />
      </StoreProvider>,
    );
    const label = (testId: string) => screen.getByTestId(testId).querySelector('span.text-small')?.textContent;
    expect(label('diff-changed-amoxicillin-cap-form')).toBe('Form');
    expect(label('diff-changed-omeprazole-cap-route')).toBe('Route');
    cleanup();
    const hero = scenarioById('hero');
    if (!hero) throw new Error('no hero');
    const demo = hero.demoScript.flatMap((st): Action[] => [{ type: 'SET_ROLE', role: st.role }, resolve(st.conflictId, st.decision, st.reasonCode)]);
    render(
      <StoreProvider initial={{ ...load('hero', [...demo, ...commit('Hero')]), view: 'history' }}>
        <HistoryView />
      </StoreProvider>,
    );
    expect(label('diff-changed-aspirin-tab-status')).toBe('Status');
  });

  // Validates: review-ui 9.4, 9.5, 16.2
  it('each "Last changed" line reads "Last changed in <id>", with the id alone in the monospace code element', () => {
    const hero = scenarioById('hero');
    if (!hero) throw new Error('no hero');
    const demo = hero.demoScript.flatMap((st): Action[] => [{ type: 'SET_ROLE', role: st.role }, resolve(st.conflictId, st.decision, st.reasonCode)]);
    const s = load('hero', [...demo, ...commit('Hero')]);
    const short = s.history.map((c) => c.id.slice(0, 7));
    renderHistoryList(s, true);
    // hero blame (expectedAfterDemoScript): atorvastatin blamed 0, never decided; metformin blamed 0, decided in 2
    expect(screen.getByTestId('blame-atorvastatin-tab').textContent).toBe(`Last changed in ${short[0]} Agreed by all sources`);
    expect(screen.getByTestId('blame-metformin-tab').textContent).toBe(`Last changed in ${short[0]} Decided in ${short[2]}: Confirmed with patient`);
    expect(screen.getByTestId('blame-aspirin-tab').textContent).toBe(`Last changed in ${short[2]} Decided in ${short[2]}: Verified with prescriber`);
    const code = screen.getByTestId('blame-commit-metformin-tab');
    expect(code.tagName).toBe('CODE');
    expect(code.textContent).toBe(short[0]);
    expect(code.className).toContain('font-mono');
    // every commit id on the line is monospace, the "Decided in" one too (review-ui 9.5)
    const ids = [...screen.getByTestId('blame-metformin-tab').querySelectorAll('code')].map((c) => [c.textContent, c.className.includes('font-mono')]);
    expect(ids).toEqual([[short[0], true], [short[2], true]]);
    // the decision statement sits on its own line
    expect(screen.getByTestId('blame-decision-metformin-tab').className.split(' ')).toContain('block');
  });

  // Validates: review-ui 9.3
  it('Hero commits (prior and new) gain no words on any line', () => {
    const hero = scenarioById('hero');
    if (!hero) throw new Error('no hero');
    const demo = hero.demoScript.flatMap((st): Action[] => [{ type: 'SET_ROLE', role: st.role }, resolve(st.conflictId, st.decision, st.reasonCode)]);
    renderHistoryList(load('hero', [...demo, ...commit(hero.demoCommit?.message ?? 'Reconcile medicines at discharge')]), true);
    expect(screen.getAllByTestId(/^list-line-/)).toHaveLength(9);
    expect(screen.queryAllByTestId(/^list-formroute-/)).toEqual([]);
  });
});
