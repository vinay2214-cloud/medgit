/**
 * Chart cells, pills, accessible names and the select placeholder for the "Dosage form and route" scenario.
 * Expected words typed by hand from data/scenarios/route-form.json `expected.formRoute` and the copy deck
 * (docs/UX_SPEC.md 8.1: form.*, route.*, cell.notStated, kind.FORM, kind.ROUTE, strip.chooseForm, strip.chooseRoute).
 *
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ConflictId } from '@core';
import { formulary, scenarioById } from '@ui/data';
import { derive } from '@ui/state/derive';
import { initialState, makeReducer } from '@ui/state/reducer';
import { selectChartRows, selectStrip } from '@ui/state/selectors';
import type { Action, AppState } from '@ui/state/types';
import { DecisionStrip } from '@ui/components/DecisionStrip';
import { ReviewChart, rowAccessibleName } from '@ui/components/ReviewChart';

afterEach(cleanup);

const reducer = makeReducer(formulary);
function routeFormState(actions: Action[] = []): AppState {
  const sc = scenarioById('route-form');
  if (!sc) throw new Error('route-form is not a Start scenario');
  return [{ type: 'LOAD_SCENARIO', scenario: sc } as Action, ...actions].reduce(reducer, initialState());
}

function renderChart(s: AppState) {
  const d = derive(s);
  if (!d.merge) throw new Error('no merge');
  render(<ReviewChart rows={selectChartRows(s, d)} sources={d.merge.sources} selectedDrugKey={null} onSelect={() => undefined} openProblems={null} problemSources={new Set()} />);
}

/** The quiet form-route line of one cell, and which of its words carry the seam underline. */
function formRoute(drugKey: string, sourceId: string): { text: string | null; marked: string[] } {
  const cell = screen.getByTestId(`cell-${drugKey}-${sourceId}`);
  const line = within(cell).queryByTestId(`formroute-${sourceId}`);
  if (!line) return { text: null, marked: [] };
  // the visible words; the sr-only field names are checked in their own test
  const text = [...line.querySelectorAll('[data-field]')].map((e) => e.textContent).join(', ');
  return { text, marked: [...line.querySelectorAll('.thread-mark')].map((e) => e.getAttribute('data-field') ?? '') };
}

describe('route-form-compare: chart for the Dosage form and route scenario', () => {
  // Validates: route-form-compare 6.1
  it.each([
    // drugKey, source, line text (null: no line), underlined fields
    ['amoxicillin-cap', 'gp', 'Tablet', ['form']],
    ['amoxicillin-cap', 'hospital', 'Capsule', ['form']],
    ['amoxicillin-cap', 'pharmacy', 'Not stated', ['form']],
    ['omeprazole-cap', 'gp', 'Not stated', ['route']],
    ['omeprazole-cap', 'hospital', 'Oral', ['route']],
    ['omeprazole-cap', 'pharmacy', 'Oral', ['route']],
    ['paracetamol-tab', 'gp', 'Syrup', ['form']],
    ['paracetamol-tab', 'hospital', 'Tablet', ['form']],
    ['paracetamol-tab', 'pharmacy', null, []],
    ['salbutamol-inhaler', 'gp', 'Inhaler, Inhaled', ['route']],
    ['salbutamol-inhaler', 'hospital', 'Inhaler, Inhaled', ['route']],
    ['salbutamol-inhaler', 'pharmacy', 'Inhaler, Oral', ['route']],
    ['metformin-tab', 'gp', 'Tablet, Oral', []],
    ['metformin-tab', 'hospital', 'Tablet, Oral', []],
    ['metformin-tab', 'pharmacy', 'Tablet, Oral', []],
    ['atorvastatin-tab', 'hospital', null, []],
    ['prednisolone-tab', 'hospital', null, []],
  ] as const)('%s / %s shows %j with the seam underline on %j', (drugKey, source, text, marked) => {
    renderChart(routeFormState());
    expect(formRoute(drugKey, source)).toEqual({ text, marked: [...marked] });
  });

  // Validates: route-form-compare 6.1, 6.6
  it('each word is named for screen readers by its field, and "Not stated" is set in italics', () => {
    renderChart(routeFormState());
    expect(formRoute('amoxicillin-cap', 'pharmacy').text).toBe('Not stated');
    expect(screen.getByTestId('cell-amoxicillin-cap-pharmacy').textContent).toContain('Form Not stated');
    expect(screen.getByTestId('cell-omeprazole-cap-gp').textContent).toContain('Route Not stated');
    expect(screen.getByTestId('cell-metformin-tab-gp').textContent).toContain('Form Tablet, Route Oral');
    expect(screen.getByTestId('cell-amoxicillin-cap-pharmacy').querySelector('[data-field="form"]')?.className).toContain('italic');
    expect(screen.getByTestId('cell-amoxicillin-cap-gp').querySelector('[data-field="form"]')?.className).not.toContain('italic');
  });

  // Validates: route-form-compare 6.1
  it('paracetamol is not listed by the pharmacy, so that cell says "Not listed" and has no form line', () => {
    renderChart(routeFormState());
    expect(screen.getByTestId('cell-paracetamol-tab-pharmacy').textContent).toBe('Not listed');
  });

  // Validates: route-form-compare 6.2
  it('rows show one Form or Route pill per FORM or ROUTE conflict, and the accessible name names the kind', () => {
    const s = routeFormState();
    renderChart(s);
    const pills = (drugKey: string) => [...screen.getByTestId(`row-${drugKey}`).querySelectorAll('[data-kind]')].map((p) => [p.getAttribute('data-kind'), p.textContent]);
    expect(pills('amoxicillin-cap')).toEqual([['FORM', 'Form']]);
    expect(pills('omeprazole-cap')).toEqual([['ROUTE', 'Route']]);
    expect(pills('paracetamol-tab')).toEqual([['OMISSION', 'Not on every list'], ['FORM', 'Form']]);
    expect(pills('salbutamol-inhaler')).toEqual([['ROUTE', 'Route']]);
    expect(pills('metformin-tab')).toEqual([]);
    const rows = selectChartRows(s, derive(s));
    const name = (k: string) => {
      const row = rows.find((r) => r.drugKey === k);
      if (!row) throw new Error(k);
      return { aria: screen.getByTestId(`row-${k}`).getAttribute('aria-label'), built: rowAccessibleName(row), display: row.displayName };
    };
    const amox = name('amoxicillin-cap');
    expect(amox.aria).toBe(`${amox.display}. Form conflict. To decide.`);
    const ome = name('omeprazole-cap');
    expect(ome.aria).toBe(`${ome.display}. Route conflict. To decide.`);
    const para = name('paracetamol-tab');
    expect(para.aria).toBe(`${para.display}. Not on every list and Form conflict. To decide.`);
  });

  // Validates: route-form-compare 6.1
  it('after choosing the hospital capsule, that cell keeps its seam underline and gains the chosen mark', () => {
    const s = routeFormState([{ type: 'RESOLVE', conflictId: 'amoxicillin-cap::FORM' as ConflictId, decision: { type: 'choose', source: 'hospital' }, reasonCode: 'PER_DISCHARGE_SUMMARY', at: '2026-11-20T10:00:00Z' }]);
    expect(s.lastError).toBeNull();
    renderChart(s);
    const cell = screen.getByTestId('cell-amoxicillin-cap-hospital');
    expect(within(cell).getByTestId('formroute-hospital').querySelector('[aria-label="Decided"]')).not.toBeNull();
    expect(screen.getByTestId('cell-amoxicillin-cap-gp').querySelector('[aria-label="Decided"]')).toBeNull();
    expect(screen.getByTestId('row-amoxicillin-cap').getAttribute('data-state')).toBe('resolved');
  });
});

describe('route-form-compare: strip claims for a medicine that is not on every list', () => {
  // Validates: route-form-compare 6.1
  it('paracetamol OMISSION: GP and Hospital show the same summary, and under it the form each states', () => {
    const s = routeFormState([{ type: 'SELECT_CONFLICT', id: 'paracetamol-tab::OMISSION' as ConflictId }]);
    const view = selectStrip(s, derive(s));
    if (!view) throw new Error('no strip view');
    render(<DecisionStrip view={view} error={null} onResolve={() => undefined} onUndo={() => undefined} onSelectConflict={() => undefined} />);
    expect(screen.getByTestId('claim-formroute-gp').textContent).toBe('Syrup');
    // a listing claim on an OMISSION is a value, not an absence
    expect(screen.getByTestId('claim-value-gp').className).not.toContain('italic');
    expect(screen.getByTestId('claim-formroute-hospital').textContent).toBe('Tablet');
    expect(screen.queryByTestId('claim-formroute-pharmacy')).toBeNull();
    expect(screen.getByTestId('claim-pharmacy').textContent).toContain('Not listed');
  });
});

describe('route-form-compare: strip claims and current decision', () => {
  function strip(id: string, actions: Action[] = []) {
    const s = routeFormState([...actions, { type: 'SELECT_CONFLICT', id: id as ConflictId }]);
    const view = selectStrip(s, derive(s));
    if (!view) throw new Error('no strip view');
    render(<DecisionStrip view={view} error={null} onResolve={() => undefined} onUndo={() => undefined} onSelectConflict={() => undefined} />);
  }

  // Validates: route-form-compare 6.1
  it('"Not stated" in a FORM or ROUTE claim is set as an absence (italic), a stated word is not', () => {
    strip('amoxicillin-cap::FORM');
    expect(screen.getByTestId('claim-value-pharmacy').textContent).toBe('Not stated');
    expect(screen.getByTestId('claim-value-pharmacy').className).toContain('italic');
    expect(screen.getByTestId('claim-value-gp').textContent).toBe('Tablet');
    expect(screen.getByTestId('claim-value-gp').className).not.toContain('italic');
  });

  // Validates: review-ui 4.5, 6.7
  it('an escalated conflict reads "With pharmacist" as its current decision, not the button wording', () => {
    strip('omeprazole-cap::ROUTE', [{ type: 'RESOLVE', conflictId: 'omeprazole-cap::ROUTE' as ConflictId, decision: { type: 'escalate' }, reasonCode: 'NEEDS_PHARMACIST_REVIEW', at: '2026-11-20T10:00:00Z' }]);
    expect(screen.getByTestId('current-decision').textContent).toBe('Current decision: With pharmacist (Needs pharmacist review, Clinician)');
  });
});

describe('route-form-compare: select placeholder', () => {
  // Validates: route-form-compare 6.3, 6.6
  it.each([
    ['amoxicillin-cap::FORM', 'custom-form', 'Choose a form', 'tablet'],
    ['salbutamol-inhaler::ROUTE', 'custom-route', 'Choose a route', 'inhaled'],
  ] as const)('%s: before a pick the select reads %j, and Apply stays disabled', (id, testId, placeholder, word) => {
    const s = routeFormState([{ type: 'SELECT_CONFLICT', id: id as ConflictId }]);
    const view = selectStrip(s, derive(s));
    if (!view) throw new Error('no strip view');
    render(<DecisionStrip view={view} error={null} onResolve={() => undefined} onUndo={() => undefined} onSelectConflict={() => undefined} />);
    fireEvent.click(screen.getByTestId('option-custom'));
    fireEvent.change(screen.getByTestId('reason-select'), { target: { value: 'CLINICAL_JUDGEMENT' } });
    const select = screen.getByTestId(testId) as HTMLSelectElement;
    expect(select.value).toBe('');
    expect(select.selectedOptions[0]?.textContent).toBe(placeholder);
    expect((screen.getByTestId('apply') as HTMLButtonElement).disabled).toBe(true);
    // choosing the placeholder again after a word gives no value, so Apply is disabled again
    fireEvent.change(select, { target: { value: word } });
    expect((screen.getByTestId('apply') as HTMLButtonElement).disabled).toBe(false);
    fireEvent.change(select, { target: { value: '' } });
    expect((screen.getByTestId('apply') as HTMLButtonElement).disabled).toBe(true);
  });
});
