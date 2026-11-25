/**
 * Route reading (docs/MERGE_SEMANTICS.md section 2a). The route is read only from the raw `route` text,
 * A raw text with a foreign character (Unicode letter, mark or number other than ASCII a-z, A-Z, 0-9) is
 * unreadable and never read around. Otherwise the whole text after norm() must exactly equal an accepted
 * text. No partial or fuzzy match, no default, nothing taken from the name, the formulary or another
 * source. Absent, or no letter, mark or number at all, gives no route and no issue; anything else that does
 * not match gives no route and UNPARSED_ROUTE.
 * Validates: route-form-compare 1.2, 1.3, 1.4, 1.8, 1.9, 2.2.
 */

import { hasForeignChar, norm, vocabularyIndex } from '../text';
import type { Route } from '../types';

/** Accepted texts after norm(), typed from section 2a. */
export const ROUTE_TEXTS: Readonly<Record<Route, readonly string[]>> = {
  oral: ['oral', 'orally', 'po', 'by mouth'],
  sublingual: ['sublingual', 'sl'],
  inhaled: ['inhaled', 'inhalation', 'by inhalation', 'inh'],
  topical: ['topical', 'topically'],
  transdermal: ['transdermal'],
  eye: ['eye', 'ocular', 'ophthalmic'],
  rectal: ['rectal', 'pr'],
  intravenous: ['intravenous', 'iv'],
  intramuscular: ['intramuscular', 'im'],
  subcutaneous: ['subcutaneous', 'subcut', 'sc', 'sq'],
};

const ROUTE_INDEX = vocabularyIndex('ROUTE_TEXTS', ROUTE_TEXTS);

export function parseRoute(text: string | undefined): { route?: Route; issue?: 'UNPARSED_ROUTE' } {
  if (text === undefined) return {};
  // Raw text, before norm() changes case. A text with a foreign character is not blank, so this check can
  // come before the blank check and the result still follows the first row of section 2a that fits.
  if (hasForeignChar(text)) return { issue: 'UNPARSED_ROUTE' };
  // No foreign character, so norm() is empty exactly when the text has no letter, mark or number: blank.
  const t = norm(text);
  if (t === '') return {};
  const route = ROUTE_INDEX.get(t);
  return route === undefined ? { issue: 'UNPARSED_ROUTE' } : { route };
}

/** Value string: the vocabulary word, or null when not stated. */
export function formatRoute(route: Route | undefined): Route | null {
  return route ?? null;
}
