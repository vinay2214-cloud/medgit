/**
 * The decision strip for FORM and ROUTE conflicts opened from an imported case file: what each source says,
 * one "Use … value" choice per claimant, and a custom value picked from the vocabulary, never typed.
 * Strings typed by hand from the copy deck (strip.use, strip.custom, kind.*, form.*, route.*, cell.notStated).
 *
 * @vitest-environment jsdom
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import routeForm from '../../data/scenarios/route-form.json';
import type { CaseState, ConflictId, RawSourceList } from '@core';
import { formulary } from '@ui/data';
import { derive } from '@ui/state/derive';
import { initialState, makeReducer } from '@ui/state/reducer';
import { selectChartRows, selectStrip } from '@ui/state/selectors';
import { DecisionStrip } from '@ui/components/DecisionStrip';

afterEach(cleanup);
beforeAll(() => {
  // jsdom lacks these; the Radix Select calls them when it opens.
  Element.prototype.scrollIntoView ??= () => undefined;
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => undefined;
});

const sc = routeForm as unknown as { id: string; patient: CaseState['patient']; syntheticNotice: string; sources: RawSourceList[] };
const reducer = makeReducer(formulary);
const imported: CaseState = { scenarioId: null, patient: sc.patient, syntheticNotice: sc.syntheticNotice, rawSources: sc.sources, history: [], resolutions: [] };

function stateWith(id: ConflictId, role: 'clinician' | 'pharmacist' = 'clinician') {
  const s0 = reducer(initialState(), { type: 'IMPORT_CASEFILE', state: imported });
  const s1 = reducer(s0, { type: 'SET_ROLE', role });
  return reducer(s1, { type: 'SELECT_CONFLICT', id });
}
function renderStrip(id: ConflictId) {
  const s = stateWith(id);
  const view = selectStrip(s, derive(s));
  if (!view) throw new Error('no strip view');
  const onResolve = vi.fn();
  render(<DecisionStrip view={view} error={null} onResolve={onResolve} onUndo={() => undefined} onSelectConflict={() => undefined} />);
  return onResolve;
}
const optionLabel = (testId: string) => screen.getByTestId(testId).closest('label')?.textContent;

const FORM_LABELS = ['Tablet', 'Capsule', 'Inhaler', 'Injection', 'Syrup', 'Oral solution', 'Oral suspension', 'Cream', 'Ointment', 'Eye drops', 'Patch'];
const ROUTE_LABELS = ['Oral', 'Sublingual', 'Inhaled', 'Topical', 'Transdermal', 'Eye', 'Rectal', 'Intravenous', 'Intramuscular', 'Subcutaneous'];

describe('route-form-compare: decision strip for FORM and ROUTE conflicts', () => {
  // Validates: route-form-compare 6.1, 6.3, 3.1, 3.2
  it.each([
    ['amoxicillin-cap::FORM', { gp: 'Tablet', hospital: 'Capsule', pharmacy: 'Not stated' }, { gp: 'GP record', hospital: 'Hospital discharge list', pharmacy: 'Pharmacy dispensing history' }],
    ['omeprazole-cap::ROUTE', { gp: 'Not stated', hospital: 'Oral', pharmacy: 'Oral' }, { gp: 'GP record', hospital: 'Hospital discharge list', pharmacy: 'Pharmacy dispensing history' }],
    ['salbutamol-inhaler::ROUTE', { gp: 'Inhaled', hospital: 'Inhaled', pharmacy: 'Oral' }, { gp: 'GP record', hospital: 'Hospital discharge list', pharmacy: 'Pharmacy dispensing history' }],
  ] as const)('%s: each claim shows its word or "Not stated", with one choice per claimant and a custom option', (id, want, labels) => {
    renderStrip(id as ConflictId);
    for (const [source, text] of Object.entries(want)) {
      expect(screen.getByTestId(`claim-${source}`).textContent, source).toContain(text);
      expect(optionLabel(`option-choose-${source}`), source).toBe(`Use ${labels[source as keyof typeof labels]} value: ${text}`);
    }
    expect(screen.getAllByTestId(/^option-choose-/)).toHaveLength(3);
    expect(optionLabel('option-custom')).toBe('Enter a different value');
    expect(screen.queryByTestId('option-include')).toBeNull();
    expect(screen.queryByTestId('option-exclude')).toBeNull();
  });

  // Validates: route-form-compare 6.3, 4.2
  it.each([
    ['amoxicillin-cap::FORM', 'custom-form', 'Form', FORM_LABELS, 'Oral suspension', 'oral-suspension'],
    ['salbutamol-inhaler::ROUTE', 'custom-route', 'Route', ROUTE_LABELS, 'Subcutaneous', 'subcutaneous'],
  ] as const)('%s: the custom value is picked from the vocabulary in a select, with copy-deck labels', (id, testId, name, labels, pick, word) => {
    const onResolve = renderStrip(id as ConflictId);
    fireEvent.click(screen.getByTestId('option-custom'));
    const trigger = screen.getByTestId(testId);
    expect(trigger.getAttribute('role')).toBe('combobox');
    expect(screen.getByRole('combobox', { name })).toBe(trigger);
    // no free-text field for the value
    expect(within(screen.getByTestId('strip')).queryAllByRole('textbox').map((t) => t.getAttribute('data-testid'))).toEqual(['note-input']);
    fireEvent.keyDown(trigger, { key: 'Enter' });
    const options = screen.getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(labels);
    const target = options.find((o) => o.textContent === pick);
    if (!target) throw new Error(`no option ${pick}`);
    fireEvent.keyDown(target, { key: 'Enter' });
    fireEvent.change(screen.getByTestId('reason-select'), { target: { value: 'PER_DISPENSING_RECORD' } });
    fireEvent.click(screen.getByTestId('apply'));
    expect(onResolve).toHaveBeenCalledWith(id, { type: 'custom', value: word }, 'PER_DISPENSING_RECORD', '');
  });

  // Validates: route-form-compare 6.3, 4.3
  it('choosing the claimant that states no form sends a choose of that source, not a value', () => {
    const onResolve = renderStrip('amoxicillin-cap::FORM' as ConflictId);
    fireEvent.click(screen.getByTestId('option-choose-pharmacy'));
    fireEvent.change(screen.getByTestId('reason-select'), { target: { value: 'PER_DISPENSING_RECORD' } });
    fireEvent.click(screen.getByTestId('apply'));
    expect(onResolve).toHaveBeenCalledWith('amoxicillin-cap::FORM', { type: 'choose', source: 'pharmacy' }, 'PER_DISPENSING_RECORD', '');
  });

  // Validates: route-form-compare 6.3, 4.2
  it.each([
    ['amoxicillin-cap::FORM', 'oral-suspension', 'Entered by hand: Oral suspension'],
    ['salbutamol-inhaler::ROUTE', 'subcutaneous', 'Entered by hand: Subcutaneous'],
  ] as const)('%s: a custom decision reads as its copy-deck word in the current decision', (id, word, text) => {
    const s0 = stateWith(id as ConflictId);
    const s = reducer(s0, { type: 'RESOLVE', conflictId: id as ConflictId, decision: { type: 'custom', value: word }, reasonCode: 'PER_DISPENSING_RECORD', at: '2026-11-20T10:00:00Z' });
    expect(s.lastError).toBeNull();
    const view = selectStrip(s, derive(s));
    if (!view) throw new Error('no strip view');
    render(<DecisionStrip view={view} error={null} onResolve={() => undefined} onUndo={() => undefined} onSelectConflict={() => undefined} />);
    expect(screen.getByTestId('current-decision').textContent).toBe(`Current decision: ${text} (Per dispensing record, Clinician)`);
  });

  // Validates: route-form-compare 6.1
  it('chart cells of the claimants are marked with the form or route field, never as an omission', () => {
    const s = stateWith('amoxicillin-cap::FORM' as ConflictId);
    const row = selectChartRows(s, derive(s)).find((r) => r.drugKey === 'amoxicillin-cap');
    expect(row?.cells.map((c) => [c.sourceId, c.inConflict])).toEqual([
      ['gp', ['form']],
      ['hospital', ['form']],
      ['pharmacy', ['form']],
    ]);
  });
});
