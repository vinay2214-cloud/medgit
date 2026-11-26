/**
 * Resolution validation and draft computation (docs/MERGE_SEMANTICS.md sections 4 and 5).
 * Validates merge-engine 6.x, 7.x, 8.x, 9.1 to 9.3.
 */

import { err, ok, type ResolveError, type ResolveErrorCode, type Result } from './errors';
import { cloneEntry, fieldOfKind, KIND_ORDER, templateEntry, type FieldKind } from './merge';
import { compareCodeUnits } from './text';
import type {
  Commit,
  Conflict,
  ConflictId,
  ConflictState,
  Decision,
  Draft,
  EffectiveResolution,
  Frequency,
  MedEntry,
  MergeResult,
  ReasonCode,
  Resolution,
  Status,
  Strength,
} from './types';

export const REASON_CODES: readonly ReasonCode[] = [
  'VERIFIED_WITH_PRESCRIBER',
  'CONFIRMED_WITH_PATIENT',
  'PER_DISPENSING_RECORD',
  'PER_DISCHARGE_SUMMARY',
  'CLINICAL_JUDGEMENT',
  'NEEDS_PHARMACIST_REVIEW',
];

export const NOTE_MAX = 280;

const STATUSES: readonly string[] = ['active', 'stopped', 'on-hold'];
const UNITS: readonly string[] = ['mg', 'mcg', 'ml', 'iu'];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function isValidStrength(v: unknown): v is Strength {
  if (!isRecord(v) || typeof v.unit !== 'string' || !UNITS.includes(v.unit)) return false;
  const values = v.values;
  return (
    Array.isArray(values) &&
    (values.length === 1 || values.length === 2) &&
    values.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)
  );
}

export function isValidFrequency(v: unknown): v is Frequency {
  if (!isRecord(v)) return false;
  if (v.kind === 'prn') return true;
  return v.kind === 'scheduled' && (v.perDay === 1 || v.perDay === 2 || v.perDay === 3 || v.perDay === 4);
}

export function isValidStatus(v: unknown): v is Status {
  return typeof v === 'string' && STATUSES.includes(v);
}

export function isValidCustomValue(kind: FieldKind, value: unknown): boolean {
  if (kind === 'DOSE') return isValidStrength(value);
  if (kind === 'FREQUENCY') return isValidFrequency(value);
  if (kind === 'STATUS') return isValidStatus(value);
  // [route-form-compare] FORM and ROUTE custom values arrive in task 7 (requirement 4.2). Until then no value
  // is valid, so a status word can never be accepted as a form or route.
  return false;
}

/**
 * [route-form-compare] Until task 7 (requirements 4.1 to 4.4) a FORM or ROUTE conflict accepts only
 * `escalate`. It stays open, so its drug stays pending and no form or route is ever written by a decision.
 */
function formRoutePending(kind: Conflict['kind']): boolean {
  return kind === 'FORM' || kind === 'ROUTE';
}

function isClaimant(conflict: Conflict, source: string): boolean {
  return conflict.claims.some((c) => c.source === source && c.entry !== null);
}

type Problem = { code: ResolveErrorCode; message: string };

/** The part of decision validity that needs only the conflict kind: type allowed for the kind, custom value fits. */
function decisionKindProblem(kind: Conflict['kind'], id: string, decision: Decision): Problem | null {
  const t = (decision as { type?: unknown }).type;
  if (kind === 'OMISSION') {
    if (t === 'include' || t === 'exclude' || t === 'escalate') return null;
    return { code: 'INVALID_DECISION', message: `${String(t)} is not allowed on a missing-medicine conflict` };
  }
  if (t === 'escalate') return null;
  if (formRoutePending(kind)) {
    return { code: 'INVALID_DECISION', message: `${String(t)} on a ${kind} conflict is not available yet` };
  }
  if (t === 'choose') {
    const source = (decision as { source?: unknown }).source;
    if (typeof source !== 'string') return { code: 'NOT_A_CLAIMANT', message: `${String(source)} has no claim on ${id}` };
    return null;
  }
  if (t === 'custom') {
    if (!isValidCustomValue(kind, (decision as { value?: unknown }).value)) {
      return { code: 'INVALID_DECISION', message: `the value does not fit a ${kind} conflict` };
    }
    return null;
  }
  return { code: 'INVALID_DECISION', message: `${String(t)} is not allowed on a ${kind} conflict` };
}

/** Decision type allowed for the kind, and choose/custom payload valid. Authorisation is separate. */
function decisionProblem(conflict: Conflict, decision: Decision): Problem | null {
  const p = decisionKindProblem(conflict.kind, conflict.id, decision);
  if (p) return p;
  if (decision.type === 'choose' && !isClaimant(conflict, decision.source)) {
    return { code: 'NOT_A_CLAIMANT', message: `${decision.source} has no claim on ${conflict.id}` };
  }
  return null;
}

/**
 * For a case file, which has no merge: whether the event's decision fits the kind named in its conflict id
 * (`<drugKey>::<KIND>`). Whether a chosen source is a claimant cannot be known without the merge.
 */
export function fitsConflictKind(r: Resolution): boolean {
  const kind = r.conflictId.slice(r.conflictId.lastIndexOf('::') + 2);
  if (!Object.prototype.hasOwnProperty.call(KIND_ORDER, kind)) return false;
  return decisionKindProblem(kind as Conflict['kind'], r.conflictId, r.decision) === null;
}

/** Latest event (highest seq) per conflict id. */
export function effectiveResolutions(resolutions: Resolution[]): Map<ConflictId, Resolution> {
  const out = new Map<ConflictId, Resolution>();
  for (const r of resolutions) {
    const cur = out.get(r.conflictId);
    if (cur === undefined || r.seq >= cur.seq) out.set(r.conflictId, r);
  }
  return out;
}

/**
 * The escalation rule (merge-engine 7.2), in one place: while the conflict's effective decision is
 * `escalate`, only a pharmacist may record a decision other than `escalate`. `effective` is the
 * conflict's effective event before `event`. Anything but the role `pharmacist` is refused (fail closed).
 */
export function escalationProblem(
  effective: Pick<Resolution, 'decision'> | undefined,
  event: { decision: Pick<Decision, 'type'>; by: { role: unknown } },
): ResolveError | null {
  if (effective?.decision.type === 'escalate' && event.decision.type !== 'escalate' && event.by.role !== 'pharmacist') {
    return { code: 'NOT_AUTHORISED', message: 'only a pharmacist can decide an escalated conflict' };
  }
  return null;
}

/** True when the head commit signed off exactly these source lists: the same ids with the same as-of dates. */
export function headCoversSources(h: Commit | null, sources: readonly { id: string; asOf: string }[]): boolean {
  if (!h || h.sourcesSeen.length === 0 || h.sourcesSeen.length !== sources.length) return false;
  const seen = new Map(h.sourcesSeen.map((s) => [s.id, s.asOf]));
  return sources.every((s) => seen.get(s.id) === s.asOf);
}

/**
 * Decisions carried from the head commit: its resolutions (without `manual`) when it covers the sources,
 * else none. They still apply to the same disagreements, so the draft and the replay start from them.
 */
export function carriedResolutions(history: readonly Commit[], sources: readonly { id: string; asOf: string }[]): Resolution[] {
  const h = history[history.length - 1] ?? null;
  if (!h || !headCoversSources(h, sources)) return [];
  return h.resolutions.map((r) => {
    const { manual: _manual, ...event } = r;
    void _manual;
    return event;
  });
}

export interface EscalationReplay {
  /** Events that pass the escalation rule, in replay order. */
  accepted: Resolution[];
  /** Events refused by the escalation rule, in replay order; `index` is the position in its input list. */
  rejected: { from: 'carried' | 'events'; index: number; resolution: Resolution; error: ResolveError }[];
}

/** Stable sort by seq: ties keep their input order. */
function bySeq(list: readonly Resolution[]): { r: Resolution; index: number }[] {
  return list.map((r, index) => ({ r, index })).sort((a, b) => a.r.seq - b.r.seq || a.index - b.index);
}

/**
 * Replay events through `escalationProblem` (interop-export 2.2): first `carried` (decisions carried from the
 * head commit), then `events`, each in seq order (ties keep input order). Every event is checked against the
 * latest earlier event on the same conflict that was accepted and `counts` (default: all). A refused event is
 * not accepted and does not become the latest, so the conflict keeps its escalation.
 */
export function replayEscalations(
  carried: readonly Resolution[],
  events: readonly Resolution[],
  counts: (r: Resolution) => boolean = () => true,
): EscalationReplay {
  const latest = new Map<ConflictId, Resolution>();
  const accepted: Resolution[] = [];
  const rejected: EscalationReplay['rejected'] = [];
  const run = (from: 'carried' | 'events', list: readonly Resolution[]) => {
    for (const { r, index } of bySeq(list)) {
      const error = escalationProblem(latest.get(r.conflictId), r);
      if (error) {
        rejected.push({ from, index, resolution: r, error });
        continue;
      }
      if (counts(r)) latest.set(r.conflictId, r);
      accepted.push(r);
    }
  };
  run('carried', carried);
  run('events', events);
  return { accepted, rejected };
}

/**
 * The events the draft and validation work from: events for a known conflict whose decision is valid for it,
 * then the escalation replay over what is left. Invalid events are discarded first, so an event that is not
 * valid for its conflict cannot end an escalation.
 */
export function acceptedEvents(merge: MergeResult, resolutions: readonly Resolution[]): Resolution[] {
  const byId = new Map(merge.conflicts.map((c) => [c.id, c]));
  const valid = resolutions.filter((r) => {
    const c = byId.get(r.conflictId);
    return c !== undefined && r.decision !== null && typeof r.decision === 'object' && decisionProblem(c, r.decision) === null;
  });
  return replayEscalations([], valid).accepted;
}

function fail(code: ResolveErrorCode, message: string): { ok: false; error: ResolveError } {
  return err({ code, message });
}

export function validateResolution(
  merge: MergeResult,
  existing: Resolution[],
  candidate: Omit<Resolution, 'seq'>,
): Result<Resolution, ResolveError> {
  const conflict = merge.conflicts.find((c) => c.id === candidate.conflictId);
  if (!conflict) return fail('INVALID_DECISION', `no conflict ${String(candidate.conflictId)}`);
  if (!REASON_CODES.includes(candidate.reasonCode)) return fail('REASON_REQUIRED', 'a reason code is required');

  const type = (candidate.decision as { type?: unknown } | null)?.type;
  if (conflict.kind === 'OMISSION' ? !['include', 'exclude', 'escalate'].includes(String(type)) : !['choose', 'custom', 'escalate'].includes(String(type))) {
    return fail('INVALID_DECISION', `${String(type)} is not allowed on a ${conflict.kind} conflict`);
  }
  const isEscalate = type === 'escalate';
  const isReview = candidate.reasonCode === 'NEEDS_PHARMACIST_REVIEW';
  if (isEscalate !== isReview) {
    return fail('INVALID_DECISION', isEscalate ? 'escalation needs the reason NEEDS_PHARMACIST_REVIEW' : 'NEEDS_PHARMACIST_REVIEW is only for escalation');
  }
  const problem = decisionProblem(conflict, candidate.decision);
  if (problem) return fail(problem.code, problem.message);
  if (candidate.note !== undefined && (typeof candidate.note !== 'string' || candidate.note.length > NOTE_MAX)) {
    return fail('INVALID_DECISION', `the note is longer than ${NOTE_MAX} characters`);
  }
  const role = candidate.by?.role;
  if (role !== 'clinician' && role !== 'pharmacist') return fail('NOT_AUTHORISED', 'unknown role');
  // The effective decision is read from the same accepted events as the draft, so the gate and the draft agree.
  const effective = effectiveResolutions(acceptedEvents(merge, existing)).get(conflict.id);
  const unauthorised = escalationProblem(effective, { decision: candidate.decision, by: { role } });
  if (unauthorised) return fail(unauthorised.code, unauthorised.message);

  const seq = existing.reduce((m, r) => Math.max(m, r.seq), 0) + 1;
  const resolution: Resolution = {
    seq,
    conflictId: conflict.id,
    decision: cloneDecision(candidate.decision),
    reasonCode: candidate.reasonCode,
    by: candidate.by.name === undefined ? { role } : { role, name: candidate.by.name },
    at: candidate.at,
  };
  if (candidate.note !== undefined) resolution.note = candidate.note;
  return ok(resolution);
}

export function cloneDecision(d: Decision): Decision {
  if (d.type === 'choose') return { type: 'choose', source: d.source };
  if (d.type === 'custom') {
    const v = d.value;
    return { type: 'custom', value: typeof v === 'string' ? v : 'values' in v ? { values: [...v.values], unit: v.unit } : { ...v } };
  }
  return { type: d.type };
}

/** Value a decided field conflict gives the field. */
function decidedValue(conflict: Conflict, decision: Decision): MedEntry[keyof MedEntry] | undefined {
  if (conflict.kind === 'OMISSION') return undefined;
  const field = fieldOfKind(conflict.kind);
  if (decision.type === 'choose') {
    const entry = conflict.claims.find((c) => c.source === decision.source)?.entry;
    return entry ? cloneEntry(entry)[field] : undefined;
  }
  if (decision.type === 'custom') {
    const copy = cloneDecision(decision);
    return copy.type === 'custom' ? copy.value : undefined;
  }
  return undefined;
}

/**
 * Compute the working draft. Total: ignores resolutions for unknown conflicts and events whose
 * decision is not valid for the conflict, then fails closed on the escalation rule: an event the rule
 * refuses is not applied and the conflict stays escalated (the effective resolution is the latest
 * valid, authorised event).
 */
export function applyResolutions(merge: MergeResult, resolutions: Resolution[]): Draft {
  const eff = effectiveResolutions(acceptedEvents(merge, resolutions));

  const excludedSet = new Set<string>();
  for (const c of merge.conflicts) {
    if (c.kind === 'OMISSION' && eff.get(c.id)?.decision.type === 'exclude') excludedSet.add(c.drugKey);
  }

  const states = {} as Record<ConflictId, ConflictState>;
  for (const c of merge.conflicts) {
    if (c.kind !== 'OMISSION' && excludedSet.has(c.drugKey)) states[c.id] = 'superseded';
    else {
      const d = eff.get(c.id);
      states[c.id] = d === undefined ? 'open' : d.decision.type === 'escalate' ? 'escalated' : 'resolved';
    }
  }

  const byDrug = new Map<string, Conflict[]>();
  for (const c of merge.conflicts) {
    const list = byDrug.get(c.drugKey) ?? [];
    list.push(c);
    byDrug.set(c.drugKey, list);
  }

  const entries: MedEntry[] = merge.clean.map((c) => cloneEntry(c.entry));
  const pendingDrugKeys: string[] = [];
  for (const [drugKey, conflicts] of byDrug) {
    if (excludedSet.has(drugKey)) continue;
    if (conflicts.some((c) => states[c.id] === 'open' || states[c.id] === 'escalated')) {
      pendingDrugKeys.push(drugKey);
      continue;
    }
    // listing sources: claims with a non-null entry, already in source id order
    const first = conflicts[0];
    if (!first) continue;
    const listed = first.claims.flatMap((c) => (c.entry ? [c.entry] : []));
    if (listed.length === 0) continue;
    const entry = templateEntry(listed);
    for (const c of conflicts) {
      if (c.kind === 'OMISSION') continue;
      const d = eff.get(c.id);
      const value = d ? decidedValue(c, d.decision) : undefined;
      if (value === undefined) continue;
      const field = fieldOfKind(c.kind);
      if (field === 'strength') entry.strength = value as Strength | null;
      else if (field === 'frequency') entry.frequency = value as Frequency | null;
      else if (field === 'status') entry.status = value as Status;
      // form, route: no decision reaches here before task 7 (formRoutePending), so nothing is written.
    }
    entries.push(entry);
  }

  entries.sort((a, b) => compareCodeUnits(a.drugKey, b.drugKey));
  pendingDrugKeys.sort(compareCodeUnits);
  const pendingCount = merge.conflicts.filter((c) => states[c.id] === 'open' || states[c.id] === 'escalated').length;
  const effective: EffectiveResolution[] = [...eff.values()]
    .sort((a, b) => compareCodeUnits(a.conflictId, b.conflictId))
    .map((r) => {
      const copy: EffectiveResolution = {
        seq: r.seq,
        conflictId: r.conflictId,
        decision: cloneDecision(r.decision),
        reasonCode: r.reasonCode,
        by: r.by.name === undefined ? { role: r.by.role } : { role: r.by.role, name: r.by.name },
        at: r.at,
        manual: r.decision.type === 'custom',
      };
      if (r.note !== undefined) copy.note = r.note;
      return copy;
    });

  return {
    states,
    entries,
    excluded: [...excludedSet].sort(compareCodeUnits),
    pendingDrugKeys,
    pendingCount,
    canCommit: pendingCount === 0,
    effective,
  };
}
