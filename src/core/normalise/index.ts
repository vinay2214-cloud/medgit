/**
 * Item and source-list normalisation, value strings and rendering.
 * Validates formulary-normaliser 2.4, 2.5, 3.5, 3.7, 6.1 to 6.5, 7.1, 7.2.
 * Validates route-form-compare 1.1, 1.5, 1.6, 1.7, 2.1, 2.2, 2.3, 3.9.
 */

import { compareCodeUnits, norm } from '../text';
import type {
  EntryFlag,
  Formulary,
  IssueCode,
  MedEntry,
  NormIssue,
  RawItem,
  RawSourceList,
  SourceList,
  Strength,
  Unit,
} from '../types';
import { formatFrequency, parseFrequency } from './frequency';
import { mapDrug } from './mapDrug';
import { formatStrength, parseStrength } from './strength';
import { parseStatus } from './status';
import { formatForm, parseForm } from './form';
import { formatRoute, parseRoute } from './route';

export { mapDrug } from './mapDrug';
export { parseStrength, formatStrength, round6 } from './strength';
export { parseFrequency, formatFrequency, FREQUENCY_SYNONYMS } from './frequency';
export { parseStatus, STATUS_SYNONYMS } from './status';
export { parseForm, formatForm, FORM_TEXTS } from './form';
export { parseRoute, formatRoute, ROUTE_TEXTS } from './route';

function str(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

function isBlank(v: string | undefined): boolean {
  return v === undefined || v.trim() === '';
}

function strengthListed(s: Strength, listed: number[][]): boolean {
  return listed.some((l) => l.length === s.values.length && l.every((v, i) => v === s.values[i]));
}

/** Normalise one raw item. Total: never throws for any input of the right shape. */
export function normaliseItem(raw: RawItem, formulary: Formulary, itemIndex = 0): { entry: MedEntry; issues: NormIssue[] } {
  const name = str(raw.name) ?? '';
  const form = str(raw.form);
  const strengthText = str(raw.strength);
  const frequencyText = str(raw.frequency);
  const statusText = str(raw.status);
  const routeText = str(raw.route);
  const issues: NormIssue[] = [];

  const id = mapDrug(name, form, formulary);
  const item = id === null ? undefined : formulary.byId.get(id);
  let drugKey: string;
  let displayName: string;
  let unit: Unit | null;
  if (item) {
    drugKey = item.id;
    displayName = item.display;
    unit = item.canonicalUnit;
  } else {
    drugKey = `unmapped:${norm(name).replace(/ /g, '-')}`;
    displayName = name.trim();
    unit = null;
    issues.push({ code: 'UNMAPPED_DRUG', itemIndex, field: 'name', text: name });
  }

  let strength = parseStrength(strengthText, unit);
  if (strength === null && isBlank(strengthText)) strength = parseStrength(name, unit);
  if (strength === null) {
    issues.push({ code: 'UNPARSED_STRENGTH', itemIndex, field: 'strength', text: isBlank(strengthText) ? name : (strengthText ?? '') });
  } else if (item && !strengthListed(strength, item.strengths)) {
    issues.push({ code: 'STRENGTH_NOT_IN_FORMULARY', itemIndex, field: 'strength', text: strengthText ?? name });
  }

  const frequency = parseFrequency(frequencyText);
  if (frequency === null) issues.push({ code: 'UNPARSED_FREQUENCY', itemIndex, field: 'frequency', text: frequencyText ?? '' });

  const st = parseStatus(statusText);
  if (st.issue) issues.push({ code: st.issue, itemIndex, field: 'status', text: statusText ?? '' });

  // [route-form-compare] Form only from raw.form, route only from raw.route (section 2a). Never from the
  // name, the formulary, another source or a default. raw.route is not given to mapDrug (requirement 1.7).
  const fo = parseForm(form);
  if (fo.issue) issues.push({ code: fo.issue, itemIndex, field: 'form', text: form ?? '' });
  else if (item && fo.form !== undefined && fo.form !== item.form) {
    issues.push({ code: 'FORM_NOT_IN_FORMULARY', itemIndex, field: 'form', text: form ?? '' });
  }
  const ro = parseRoute(routeText);
  if (ro.issue) issues.push({ code: ro.issue, itemIndex, field: 'route', text: routeText ?? '' });
  else if (item && ro.route !== undefined && ro.route !== item.route) {
    issues.push({ code: 'ROUTE_NOT_IN_FORMULARY', itemIndex, field: 'route', text: routeText ?? '' });
  }

  const flags = [...new Set(issues.map((i) => i.code as EntryFlag))].sort(compareCodeUnits);
  // Conditional spreads: a not-stated form or route is an absent key, never undefined or null (requirement 2.3).
  const entry: MedEntry = {
    drugKey,
    displayName,
    strength,
    frequency,
    status: st.status,
    ...(fo.form !== undefined ? { form: fo.form } : {}),
    ...(ro.route !== undefined ? { route: ro.route } : {}),
    flags,
  };
  return { entry, issues };
}

/**
 * Normalise a whole source list: keep the first item of each drugKey, report later ones as
 * DUPLICATE_DRUG (blocking: the list becomes invalid), sort entries by drugKey.
 */
export function normaliseSourceList(raw: RawSourceList, formulary: Formulary): { list: SourceList; issues: NormIssue[] } {
  const byKey = new Map<string, MedEntry>();
  const issues: NormIssue[] = [];
  const items = Array.isArray(raw.items) ? raw.items : [];
  items.forEach((item, index) => {
    const { entry, issues: itemIssues } = normaliseItem(item, formulary, index);
    if (byKey.has(entry.drugKey)) {
      issues.push({ code: 'DUPLICATE_DRUG', itemIndex: index, field: 'name', text: str(item.name) ?? '' });
      return;
    }
    byKey.set(entry.drugKey, entry);
    issues.push(...itemIssues);
  });
  const entries = [...byKey.values()].sort((a, b) => compareCodeUnits(a.drugKey, b.drugKey));
  const valid = !issues.some((i) => i.code === 'DUPLICATE_DRUG');
  return { list: { id: raw.id, label: raw.label, kind: raw.kind, asOf: raw.asOf, entries, valid }, issues };
}

/** Value string "<strength>|<frequency>|<status>", for example "500 mg|2/day|active". */
export function formatEntry(e: Pick<MedEntry, 'strength' | 'frequency' | 'status'>): string {
  return `${formatStrength(e.strength)}|${formatFrequency(e.frequency)}|${e.status}`;
}

/** [route-form-compare] Form-route summary "<form>|<route>", with null for not stated, e.g. "tablet|oral". */
export function formatFormRoute(e: Pick<MedEntry, 'form' | 'route'>): string {
  return `${String(formatForm(e.form))}|${String(formatRoute(e.route))}`;
}

/** Turn an entry back into a raw item that normalises to the same values (for mapped drugs). */
export function renderRaw(entry: MedEntry): RawItem {
  const raw: RawItem = { name: entry.displayName };
  // The vocabulary word is itself an accepted text after norm() ("eye-drops" reads as "eye drops").
  if (entry.form !== undefined) raw.form = entry.form;
  if (entry.route !== undefined) raw.route = entry.route;
  if (entry.strength !== null) raw.strength = formatStrength(entry.strength);
  if (entry.frequency !== null) raw.frequency = entry.frequency.kind === 'prn' ? 'PRN' : `${entry.frequency.perDay}/day`;
  raw.status = entry.status; // "on-hold" normalises to "on hold"
  return raw;
}

// A Record over the IssueCode union, so adding a code to the union without listing it here fails to compile
// (casefile.ts derives the importable entry flags from this list).
const ISSUE_CODE_SET: Record<IssueCode, true> = {
  UNMAPPED_DRUG: true,
  UNPARSED_STRENGTH: true,
  STRENGTH_NOT_IN_FORMULARY: true,
  UNPARSED_FREQUENCY: true,
  UNPARSED_STATUS: true,
  DUPLICATE_DRUG: true,
  UNPARSED_FORM: true,
  UNPARSED_ROUTE: true,
  FORM_NOT_IN_FORMULARY: true,
  ROUTE_NOT_IN_FORMULARY: true,
};
export const ISSUE_CODES: readonly IssueCode[] = Object.keys(ISSUE_CODE_SET) as IssueCode[];
