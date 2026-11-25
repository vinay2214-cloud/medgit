/**
 * Problems panel lines for the four route-form-compare issue codes.
 *
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { IssuesPanel } from '@ui/components/Panels';

afterEach(cleanup);

// Typed by hand from docs/UX_SPEC.md section 8.1 (issue.* rows).
const DECK = {
  UNPARSED_FORM: 'The form could not be read. It is shown as not stated.',
  UNPARSED_ROUTE: 'The route could not be read. It is shown as not stated.',
  FORM_NOT_IN_FORMULARY: "This list gives a different form from the formulary entry. The list's form is kept.",
  ROUTE_NOT_IN_FORMULARY: "This list gives a different route from the formulary entry. The list's route is kept.",
};

describe('route-form-compare: problems panel', () => {
  // Validates: route-form-compare 6.4, 6.6
  it('lists each of the four new issue codes with its copy-deck text', () => {
    const issues = Object.keys(DECK).map((code, i) => ({ code, itemIndex: i, text: 'не tablet', name: 'Metformin' }));
    render(<IssuesPanel groups={[{ sourceId: 'gp', label: 'GP record', issues }]} open onToggle={() => undefined} />);
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(items).toEqual(Object.values(DECK));
  });
});
