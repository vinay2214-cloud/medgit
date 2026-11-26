/**
 * A deliberately small FHIR R4 subset: one Bundle (collection) of MedicationStatement resources
 * built from a commit. Local code system URNs, no terminology. Not a validated FHIR profile.
 * Validates interop-export 3.x, 4.x.
 */

import { err, ok, type FhirError, type Result } from './errors';
import { formatFrequency, formatStrength, FORM_TEXTS, parseStrength, ROUTE_TEXTS } from './normalise/index';
import { compareCodeUnits, norm } from './text';
import type { Commit, DoseForm, Frequency, MedEntry, ReasonCode, Route, Status } from './types';

export interface FhirCoding {
  system: string;
  code: string;
  display: string;
}

export interface FhirTag {
  system: 'urn:medgit:tags';
  code: 'synthetic';
  display: 'Synthetic data, not for clinical use';
}

export interface FhirDosage {
  text?: string;
  timing?: { repeat: { frequency: number; period: 1; periodUnit: 'd' } };
  asNeededBoolean?: boolean;
  /** [route-form-compare] Only when the entry states a route (requirement 5.5). */
  route?: { coding: [{ system: 'urn:medgit:route'; code: Route; display: Route }]; text: Route };
}

export type FhirExtension = { url: 'urn:medgit:ext:strength'; valueString: string } | { url: 'urn:medgit:ext:form'; valueString: DoseForm };

export interface FhirMedicationStatement {
  resourceType: 'MedicationStatement';
  id: string;
  meta: { tag: FhirTag[] };
  status: Status;
  medicationCodeableConcept: { coding?: FhirCoding[]; text: string };
  subject: { display: string };
  dateAsserted: string;
  extension?: FhirExtension[];
  dosage?: FhirDosage[];
  note?: { text: string }[];
}

export interface FhirBundle {
  resourceType: 'Bundle';
  type: 'collection';
  meta: { tag: FhirTag[] };
  identifier: { system: 'urn:medgit:commit'; value: string };
  timestamp: string;
  entry: { fullUrl: string; resource: FhirMedicationStatement }[];
}

export const SYNTHETIC_TAG: FhirTag = { system: 'urn:medgit:tags', code: 'synthetic', display: 'Synthetic data, not for clinical use' };

export const REASON_LABELS: Readonly<Record<ReasonCode, string>> = {
  VERIFIED_WITH_PRESCRIBER: 'Verified with prescriber',
  CONFIRMED_WITH_PATIENT: 'Confirmed with patient',
  PER_DISPENSING_RECORD: 'Per dispensing record',
  PER_DISCHARGE_SUMMARY: 'Per discharge summary',
  CLINICAL_JUDGEMENT: 'Clinical judgement',
  NEEDS_PHARMACIST_REVIEW: 'Needs pharmacist review',
};

function noteFor(commit: Commit, entry: MedEntry): string | null {
  const forDrug = commit.resolutions
    .filter((r) => r.conflictId.slice(0, r.conflictId.lastIndexOf('::')) === entry.drugKey)
    .filter((r) => r.decision.type !== 'escalate' && !(r.conflictId.endsWith('::OMISSION') && r.decision.type === 'exclude'))
    .sort((a, b) => compareCodeUnits(a.conflictId, b.conflictId));
  const custom = forDrug.find((r) => r.decision.type === 'custom');
  if (custom) return `Entered by hand: ${REASON_LABELS[custom.reasonCode]}`;
  const first = forDrug[0];
  if (first) return `Decided: ${REASON_LABELS[first.reasonCode]}`;
  if (commit.agreements.some((a) => a.drugKey === entry.drugKey)) return 'Agreed by all sources';
  return null;
}

function dosageOf(entry: MedEntry): FhirDosage | null {
  const parts = [entry.strength ? formatStrength(entry.strength) : null, entry.frequency ? formatFrequency(entry.frequency) : null].filter(
    (p): p is string => p !== null,
  );
  // [route-form-compare] A stated route alone still gives dosage[0], holding only the route (design.md).
  if (parts.length === 0 && entry.route === undefined) return null;
  const d: FhirDosage = parts.length > 0 ? { text: parts.join(', ') } : {};
  if (entry.frequency?.kind === 'scheduled') {
    d.timing = { repeat: { frequency: entry.frequency.perDay, period: 1, periodUnit: 'd' } };
    d.asNeededBoolean = false;
  } else if (entry.frequency?.kind === 'prn') {
    d.asNeededBoolean = true;
  }
  if (entry.route !== undefined) d.route = { coding: [{ system: 'urn:medgit:route', code: entry.route, display: entry.route }], text: entry.route };
  return d;
}

/** Deterministic; no clock and no random numbers. Times come from the commit. */
export function toFhirBundle(commit: Commit, ctx: { patientLabel: string }): FhirBundle {
  const short = commit.id.slice(0, 7);
  const entries = [...commit.entries].sort((a, b) => compareCodeUnits(a.drugKey, b.drugKey));
  return {
    resourceType: 'Bundle',
    type: 'collection',
    meta: { tag: [{ ...SYNTHETIC_TAG }] },
    identifier: { system: 'urn:medgit:commit', value: commit.id },
    timestamp: commit.at,
    entry: entries.map((e) => {
      const id = `${short}-${e.drugKey}`;
      const mapped = !e.drugKey.startsWith('unmapped:');
      const resource: FhirMedicationStatement = {
        resourceType: 'MedicationStatement',
        id,
        meta: { tag: [{ ...SYNTHETIC_TAG }] },
        status: e.status,
        medicationCodeableConcept: mapped
          ? { coding: [{ system: 'urn:medgit:formulary', code: e.drugKey, display: e.displayName }], text: e.displayName }
          : { text: e.displayName },
        subject: { display: ctx.patientLabel },
        dateAsserted: commit.at,
      };
      // [route-form-compare] the form extension follows the strength extension; each only when stated (5.5)
      const extension: FhirExtension[] = [];
      if (e.strength) extension.push({ url: 'urn:medgit:ext:strength', valueString: formatStrength(e.strength) });
      if (e.form !== undefined) extension.push({ url: 'urn:medgit:ext:form', valueString: e.form });
      if (extension.length > 0) resource.extension = extension;
      const dosage = dosageOf(e);
      if (dosage) resource.dosage = [dosage];
      const note = noteFor(commit, e);
      if (note) resource.note = [{ text: note }];
      return { fullUrl: `urn:medgit:${id}`, resource };
    }),
  };
}

// ------------------------------------------------------------------ import (reads only what MedGit writes)

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function bad(message: string): { ok: false; error: FhirError } {
  return err({ code: 'FHIR_INVALID', message });
}

export function fromFhirBundle(bundle: unknown): Result<MedEntry[], FhirError> {
  try {
    if (!isRecord(bundle) || bundle.resourceType !== 'Bundle' || bundle.type !== 'collection') return bad('not a Bundle of type collection');
    if (!Array.isArray(bundle.entry)) return bad('the bundle has no entry list');
    const out: MedEntry[] = [];
    for (let i = 0; i < bundle.entry.length; i++) {
      const wrapper: unknown = bundle.entry[i];
      const res = isRecord(wrapper) ? wrapper.resource : undefined;
      if (!isRecord(res) || res.resourceType !== 'MedicationStatement') return bad(`entry[${i}] is not a MedicationStatement`);
      const status = res.status;
      if (status !== 'active' && status !== 'stopped' && status !== 'on-hold') return bad(`entry[${i}] lacks a valid status`);
      const concept = res.medicationCodeableConcept;
      if (!isRecord(concept)) return bad(`entry[${i}] lacks medicationCodeableConcept`);
      const coding = Array.isArray(concept.coding) ? concept.coding.find((c: unknown) => isRecord(c) && c.system === 'urn:medgit:formulary') : undefined;
      const textValue = typeof concept.text === 'string' ? concept.text : undefined;
      let drugKey: string;
      let displayName: string;
      if (isRecord(coding) && typeof coding.code === 'string' && coding.code !== '') {
        drugKey = coding.code;
        displayName = typeof coding.display === 'string' ? coding.display : (textValue ?? coding.code);
      } else if (textValue !== undefined && textValue.trim() !== '') {
        drugKey = `unmapped:${norm(textValue).replace(/ /g, '-')}`;
        displayName = textValue;
      } else {
        return bad(`entry[${i}] has neither a MedGit coding nor text`);
      }
      const ext = Array.isArray(res.extension) ? res.extension.find((x: unknown) => isRecord(x) && x.url === 'urn:medgit:ext:strength') : undefined;
      const strength = isRecord(ext) && typeof ext.valueString === 'string' ? parseStrength(ext.valueString, null) : null;
      let frequency: Frequency | null = null;
      const dosage: unknown = Array.isArray(res.dosage) ? res.dosage[0] : undefined;
      if (isRecord(dosage)) {
        if (dosage.asNeededBoolean === true) frequency = { kind: 'prn' };
        else if (isRecord(dosage.timing) && isRecord(dosage.timing.repeat)) {
          const r = dosage.timing.repeat;
          const n = r.frequency;
          if (r.period === 1 && r.periodUnit === 'd' && (n === 1 || n === 2 || n === 3 || n === 4)) frequency = { kind: 'scheduled', perDay: n };
        }
      }
      // [route-form-compare] Form and route only as MedGit writes them (requirement 5.6, design.md): a value that
      // is not a vocabulary word, a second form extension or a route coding of another system is FHIR_INVALID,
      // never repaired. Not present stays an absent key.
      const forms = Array.isArray(res.extension) ? res.extension.filter((x: unknown) => isRecord(x) && x.url === 'urn:medgit:ext:form') : [];
      if (forms.length > 1) return bad(`entry[${i}] has more than one form extension`);
      const formExt: unknown = forms[0];
      let form: DoseForm | undefined;
      if (formExt !== undefined) {
        const v = isRecord(formExt) ? formExt.valueString : undefined;
        if (typeof v !== 'string' || !Object.prototype.hasOwnProperty.call(FORM_TEXTS, v)) return bad(`entry[${i}] has a form that is not a MedGit form word`);
        form = v as DoseForm;
      }
      let route: Route | undefined;
      if (Array.isArray(res.dosage) && res.dosage.slice(1).some((d: unknown) => isRecord(d) && d.route !== undefined)) {
        return bad(`entry[${i}] has a route outside dosage[0]`);
      }
      if (isRecord(dosage) && dosage.route !== undefined) {
        const rc = dosage.route;
        const coding: unknown = isRecord(rc) && Array.isArray(rc.coding) && rc.coding.length === 1 ? rc.coding[0] : undefined;
        const code = isRecord(coding) && coding.system === 'urn:medgit:route' ? coding.code : undefined;
        // As written by toFhirBundle: one coding whose display and the route text are the same word as the code.
        const written = typeof code === 'string' && isRecord(coding) && coding.display === code && isRecord(rc) && rc.text === code;
        if (!written || !Object.prototype.hasOwnProperty.call(ROUTE_TEXTS, code)) return bad(`entry[${i}] has a route that is not a MedGit route word`);
        route = code as Route;
      }
      out.push({ drugKey, displayName, strength, frequency, status, ...(form !== undefined ? { form } : {}), ...(route !== undefined ? { route } : {}), flags: [] });
    }
    return ok(out);
  } catch {
    return bad('the bundle could not be read');
  }
}
