/**
 * Interim (task 6): a FORM or ROUTE conflict opened from an imported case file shows what each source says
 * for that field, and offers only escalation until tasks 7 and 12.
 *
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import routeForm from '../../data/scenarios/route-form.json';
import type { CaseState, ConflictId, RawSourceList } from '@core';
import { formulary } from '@ui/data';
import { derive } from '@ui/state/derive';
import { initialState, makeReducer } from '@ui/state/reducer';
import { selectChartRows, selectStrip } from '@ui/state/selectors';
import { DecisionStrip } from '@ui/components/DecisionStrip';

afterEach(cleanup);

const sc = routeForm as unknown as { id: string; patient: CaseState['patient']; syntheticNotice: string; sources: RawSourceList[] };
const reducer = makeReducer(formulary);
const imported: CaseState = { scenarioId: null, patient: sc.patient, syntheticNotice: sc.syntheticNotice, rawSources: sc.sources, history: [], resolutions: [] };

function stateWith(id: ConflictId) {
  const s0 = reducer(initialState(), { type: 'IMPORT_CASEFILE', state: imported });
  return reducer(s0, { type: 'SELECT_CONFLICT', id });
}

describe('route-form-compare: interim strip for FORM and ROUTE conflicts', () => {
  // Typed by hand from section 8a and the copy deck (form.*, route.*, cell.notStated).
  // Validates: route-form-compare 6.1, 3.1, 3.2
  it.each([
    ['amoxicillin-cap::FORM', { gp: 'Tablet', hospital: 'Capsule', pharmacy: 'Not stated' }],
    ['omeprazole-cap::ROUTE', { gp: 'Not stated', hospital: 'Oral', pharmacy: 'Oral' }],
    ['salbutamol-inhaler::ROUTE', { gp: 'Inhaled', hospital: 'Inhaled', pharmacy: 'Oral' }],
  ] as const)('%s: each claim shows that source\'s word or "Not stated", and no choose or custom option is offered', (id, want) => {
    const s = stateWith(id);
    const view = selectStrip(s, derive(s));
    if (!view) throw new Error('no strip view');
    render(<DecisionStrip view={view} error={null} onResolve={() => undefined} onUndo={() => undefined} onSelectConflict={() => undefined} />);
    for (const [source, text] of Object.entries(want)) expect(screen.getByTestId(`claim-${source}`).textContent, source).toContain(text);
    expect(screen.queryByTestId(/^option-choose-/)).toBeNull();
    expect(screen.queryByTestId('option-custom')).toBeNull();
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
