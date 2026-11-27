/**
 * fast-check generators. Small universes so that conflicts are common (see .kiro/steering/testing-pbt.md).
 */
import fc from 'fast-check';
import {
  applyResolutions,
  commitDraft,
  fixedClock,
  mergeSources,
  normaliseSourceList,
  validateResolution,
  type Commit,
  type Conflict,
  type Decision,
  type DoseForm,
  type FormularyItem,
  type Frequency,
  type MedEntry,
  type RawItem,
  type RawSourceList,
  type ReasonCode,
  type Resolution,
  type Role,
  type Route,
  type SourceList,
  type Status,
  type Strength,
} from '@core';
import { formulary } from './data';

// ------------------------------------------------------------------ normaliser

export const genFormularyItem: fc.Arbitrary<FormularyItem> = fc.constantFrom(...formulary.items);

export const genFreqCanonical: fc.Arbitrary<Frequency> = fc.oneof(
  fc.constantFrom<1 | 2 | 3 | 4>(1, 2, 3, 4).map((perDay): Frequency => ({ kind: 'scheduled', perDay })),
  fc.constant<Frequency>({ kind: 'prn' }),
);

export const genStatus: fc.Arbitrary<Status> = fc.constantFrom<Status>('active', 'stopped', 'on-hold');

/** Random upper/lower case per character. */
export function genMessyCase(s: string): fc.Arbitrary<string> {
  return fc.array(fc.boolean(), { minLength: s.length, maxLength: s.length }).map((flags) =>
    [...s].map((ch, i) => (flags[i] ? ch.toUpperCase() : ch.toLowerCase())).join(''),
  );
}

/** Tokens joined by random runs of separators from " -_/." with random case. */
export function genMessyAlias(alias: string): fc.Arbitrary<string> {
  const toks = alias.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const sep = fc.stringMatching(/^[ \-_/.]{1,3}$/);
  return fc
    .tuple(fc.array(sep, { minLength: toks.length + 1, maxLength: toks.length + 1 }), genMessyCase(toks.join('\u0000')))
    .map(([seps, cased]) => {
      const parts = cased.split('\u0000');
      return (seps[0] ?? '') + parts.map((p, i) => p + (i < parts.length - 1 ? (seps[i + 1] ?? ' ') : '')).join('') + (seps[toks.length] ?? '');
    });
}

// ------------------------------------------------------------------ merge universe

export const SOURCE_IDS = ['gp', 'hospital', 'patient', 'pharmacy'] as const;
export const DRUG_KEYS = ['aspirin-tab', 'atorvastatin-tab', 'metformin-tab', 'amlodipine-tab', 'paracetamol-tab'] as const;
const STRENGTHS: Strength[] = [{ values: [5], unit: 'mg' }, { values: [10], unit: 'mg' }, { values: [800, 160], unit: 'mg' }];
const FREQS: Frequency[] = [{ kind: 'scheduled', perDay: 1 }, { kind: 'scheduled', perDay: 2 }, { kind: 'prn' }];

// [route-form-compare] design.md "Correctness properties": form from {absent, tablet, capsule}, route from
// {absent, oral, inhaled}, absent with probability 0.5, so agreement and disagreement are both common.
export const GEN_FORMS = ['tablet', 'capsule'] as const satisfies readonly DoseForm[];
export const GEN_ROUTES = ['oral', 'inhaled'] as const satisfies readonly Route[];
export const genOptForm: fc.Arbitrary<DoseForm | undefined> = fc.option(fc.constantFrom<DoseForm>(...GEN_FORMS), { nil: undefined, freq: 2 });
export const genOptRoute: fc.Arbitrary<Route | undefined> = fc.option(fc.constantFrom<Route>(...GEN_ROUTES), { nil: undefined, freq: 2 });

type EntryValues = { strength: Strength | null; frequency: Frequency; status: Status; form: DoseForm | undefined; route: Route | undefined };

const genEntryValues: fc.Arbitrary<EntryValues> = fc.record({
  strength: fc.oneof({ weight: 6, arbitrary: fc.constantFrom(...STRENGTHS) }, { weight: 1, arbitrary: fc.constant(null) }),
  frequency: fc.constantFrom(...FREQS),
  status: fc.constantFrom<Status>('active', 'stopped'),
  form: genOptForm,
  route: genOptRoute,
});

/** Not stated is an absent key, never `form: undefined` (route-form-compare 2.3). */
function entryOf(drugKey: string, v: EntryValues, name: string): MedEntry {
  return {
    drugKey,
    displayName: name,
    strength: v.strength === null ? null : { values: [...v.strength.values], unit: v.strength.unit },
    frequency: { ...v.frequency },
    status: v.status,
    ...(v.form !== undefined ? { form: v.form } : {}),
    ...(v.route !== undefined ? { route: v.route } : {}),
    flags: [],
  };
}

/** A per-drug "prototype" value shared by sources with probability, so agreement is common. */
export const genSourceLists: fc.Arbitrary<SourceList[]> = fc
  .tuple(
    fc.subarray([...SOURCE_IDS], { minLength: 2, maxLength: 4 }),
    fc.array(genEntryValues, { minLength: DRUG_KEYS.length, maxLength: DRUG_KEYS.length }),
  )
  .chain(([ids, protos]) =>
    fc.tuple(
      ...ids.map((id) =>
        fc
          .array(
            fc.record({
              listed: fc.integer({ min: 1, max: 10 }).map((n) => n > 3), // omitted with probability 0.3
              own: fc.oneof({ weight: 3, arbitrary: fc.constant(null) }, { weight: 1, arbitrary: genEntryValues }),
            }),
            { minLength: DRUG_KEYS.length, maxLength: DRUG_KEYS.length },
          )
          .map(
            (choices): SourceList => ({
              id,
              label: `${id} list`,
              kind: 'prescriber',
              asOf: '2026-11-01',
              valid: true,
              entries: DRUG_KEYS.flatMap((k, i) => {
                const c = choices[i];
                const proto = protos[i];
                if (!c || !proto || !c.listed) return [];
                return [entryOf(k, c.own ?? proto, `${k} from ${id}`)];
              }).sort((a, b) => (a.drugKey < b.drugKey ? -1 : 1)),
            }),
          ),
      ),
    ),
  );

/** [route-form-compare] Legacy lists: the same generator with every form and route removed (absent keys). */
export const genLegacySourceLists: fc.Arbitrary<SourceList[]> = genSourceLists.map((lists) =>
  lists.map((l) => ({ ...l, entries: l.entries.map(({ form: _f, route: _r, ...e }) => (void _f, void _r, e)) })),
);

/**
 * [route-form-compare] Legacy raw texts, chosen by hand from section 2a and requirements 1.3 and 1.4: each one
 * reads as not stated. Blank (no letter, mark or number), a foreign character, or not an accepted text.
 */
const NOT_STATED_FORM_TEXTS = ['', ' ', ' - / ', '\u00A0', '\u2013', '***', 't\u0430blet', '\u0442\u0430\u0431\u043B\u0435\u0442\u043A\u0430', '\u9320', 'capsul\u00E9', '\uFF54\uFF41\uFF42', 'pill', 'tablet capsule'];
const NOT_STATED_ROUTE_TEXTS = ['', ' ', '..', '\u00A0', '\u2605', '\u043F\u043E \u0440\u0442\u0443', 'or\u00E1l', '\uFF50\uFF4F', 'inhaled \u0663', 'per os', 'mouth'];
const genNotStated = (texts: readonly string[]): fc.Arbitrary<string | undefined> => fc.option(fc.constantFrom(...texts), { nil: undefined, freq: 2 });

const genRawValues = fc.record(
  {
    strength: fc.constantFrom('5 mg', '10mg', '500 mg', 'x'),
    frequency: fc.constantFrom('OD', 'bd', 'PRN', '2/day', 'qqq'),
    status: fc.constantFrom('active', 'stopped', 'on hold'),
    form: genNotStated(NOT_STATED_FORM_TEXTS),
    route: genNotStated(NOT_STATED_ROUTE_TEXTS),
  },
  { requiredKeys: [] },
);

/**
 * [route-form-compare] Legacy raw lists: 2 to 4 sources, each listing some of DRUG_KEYS by a formulary alias in
 * random case, with raw form and route absent or not stated. A shared per-drug prototype keeps agreement common.
 */
export const genLegacyRawSourceLists: fc.Arbitrary<RawSourceList[]> = fc
  .tuple(fc.subarray([...SOURCE_IDS], { minLength: 2, maxLength: 4 }), fc.array(genRawValues, { minLength: DRUG_KEYS.length, maxLength: DRUG_KEYS.length }))
  .chain(([ids, protos]) =>
    fc.tuple(
      ...ids.map((id) =>
        fc
          .array(
            fc.record({
              listed: fc.integer({ min: 1, max: 10 }).map((n) => n > 3),
              own: fc.oneof({ weight: 3, arbitrary: fc.constant(null) }, { weight: 1, arbitrary: genRawValues }),
              alias: fc.nat(),
              cased: fc.array(fc.boolean(), { minLength: 40, maxLength: 40 }),
            }),
            { minLength: DRUG_KEYS.length, maxLength: DRUG_KEYS.length },
          )
          .map(
            (choices): RawSourceList => ({
              id,
              label: `${id} list`,
              kind: 'prescriber',
              asOf: '2026-11-01',
              items: DRUG_KEYS.flatMap((k, i): RawItem[] => {
                const c = choices[i];
                const proto = protos[i];
                const item = formulary.byId.get(k);
                if (!c || !proto || !item || !c.listed) return [];
                const alias = item.aliases[c.alias % item.aliases.length] ?? item.display;
                const name = [...alias].map((ch, j) => (c.cased[j % c.cased.length] ? ch.toUpperCase() : ch)).join('');
                const v = c.own ?? proto;
                return [{ name, ...(v.strength !== undefined ? { strength: v.strength } : {}), ...(v.frequency !== undefined ? { frequency: v.frequency } : {}), ...(v.status !== undefined ? { status: v.status } : {}), ...(v.form !== undefined ? { form: v.form } : {}), ...(v.route !== undefined ? { route: v.route } : {}) }];
              }),
            }),
          ),
      ),
    ),
  );

/** [route-form-compare] The legacy raw lists above, through the normaliser (the path P-RF8's second variant covers). */
export const genNormalisedLegacySourceLists: fc.Arbitrary<SourceList[]> = genLegacyRawSourceLists.map((raws) => raws.map((r) => normaliseSourceList(r, formulary).list));

export const genBase: fc.Arbitrary<Commit> = fc
  .array(fc.tuple(fc.constantFrom(...DRUG_KEYS), genEntryValues), { maxLength: 5 })
  .map((pairs) => {
    const map = new Map(pairs.map(([k, v]) => [k, entryOf(k, v, k)]));
    return {
      id: 'base',
      parentId: null,
      message: 'base',
      author: { role: 'pharmacist' },
      at: '2026-01-01T00:00:00Z',
      entries: [...map.values()].sort((a, b) => (a.drugKey < b.drugKey ? -1 : 1)),
      resolutions: [],
      agreements: [],
      sourcesSeen: [],
    } as Commit;
  });

const HUMAN_REASONS: ReasonCode[] = ['VERIFIED_WITH_PRESCRIBER', 'CONFIRMED_WITH_PATIENT', 'PER_DISPENSING_RECORD', 'PER_DISCHARGE_SUMMARY', 'CLINICAL_JUDGEMENT'];

/** A decision that validateResolution accepts for this conflict (ignoring authorisation). */
export function genValidDecision(conflict: Conflict): fc.Arbitrary<{ decision: Decision; reasonCode: ReasonCode }> {
  const reason = fc.constantFrom(...HUMAN_REASONS);
  if (conflict.kind === 'OMISSION') {
    return fc.record({ decision: fc.constantFrom<Decision>({ type: 'include' }, { type: 'exclude' }), reasonCode: reason });
  }
  const claimants = conflict.claims.filter((c) => c.entry !== null).map((c) => c.source);
  const custom: fc.Arbitrary<Decision> =
    conflict.kind === 'DOSE'
      ? fc.constantFrom(...STRENGTHS, { values: [7.5], unit: 'mg' as const }).map((value) => ({ type: 'custom', value }))
      : conflict.kind === 'FREQUENCY'
        ? genFreqCanonical.map((value) => ({ type: 'custom', value }))
        : conflict.kind === 'FORM'
          ? fc.constantFrom<DoseForm>('tablet', 'capsule', 'syrup', 'eye-drops').map((value) => ({ type: 'custom', value }))
          : conflict.kind === 'ROUTE'
            ? fc.constantFrom<Route>('oral', 'inhaled', 'subcutaneous').map((value) => ({ type: 'custom', value }))
            : genStatus.map((value) => ({ type: 'custom', value }));
  return fc.record({
    decision: fc.oneof({ weight: 3, arbitrary: fc.constantFrom(...claimants).map((source): Decision => ({ type: 'choose', source })) }, { weight: 1, arbitrary: custom }),
    reasonCode: reason,
  });
}

/** Valid decisions (pharmacist) for every conflict, in conflict order. */
export function resolveAll(conflicts: Conflict[], picks: { decision: Decision; reasonCode: ReasonCode }[], role: Role = 'pharmacist'): Omit<Resolution, 'seq'>[] {
  return conflicts.map((c, i) => {
    const p = picks[i];
    if (!p) throw new Error('missing pick');
    return { conflictId: c.id, decision: p.decision, reasonCode: p.reasonCode, by: { role }, at: `2026-11-20T10:00:${String(i % 60).padStart(2, '0')}Z` };
  });
}

/** History of n commits: merge generated sources against the head, decide everything, commit. */
export function genChain(n: { min: number; max: number }, sources: fc.Arbitrary<SourceList[]> = genSourceLists): fc.Arbitrary<Commit[]> {
  const round = fc.tuple(sources, fc.array(fc.nat(), { minLength: 20, maxLength: 20 }));
  return fc.array(round, { minLength: n.min, maxLength: n.max }).map((rounds) => {
    const history: Commit[] = [];
    rounds.forEach(([sources, seeds], r) => {
      const head = history[history.length - 1] ?? null;
      const m = mergeSources(sources, head);
      if (!m.ok) throw new Error(m.error.code);
      const events: Resolution[] = [];
      m.value.conflicts.forEach((c, i) => {
        const seed = seeds[i % seeds.length] ?? 0;
        const claimants = c.claims.filter((x) => x.entry !== null);
        const decision: Decision =
          c.kind === 'OMISSION'
            ? seed % 2 === 0
              ? { type: 'include' }
              : { type: 'exclude' }
            : { type: 'choose', source: claimants[seed % claimants.length]?.source ?? '' };
        const reasonCode = HUMAN_REASONS[seed % HUMAN_REASONS.length] ?? 'CLINICAL_JUDGEMENT';
        const v = validateResolution(m.value, events, { conflictId: c.id, decision, reasonCode, by: { role: 'pharmacist' }, at: `t${r}-${i}` });
        if (!v.ok) throw new Error(v.error.code);
        events.push(v.value);
      });
      const c = commitDraft({
        merge: m.value,
        draft: applyResolutions(m.value, events),
        parent: head,
        message: `Round ${r}`,
        author: { role: 'pharmacist', name: 'Demo Pharmacist' },
        clock: fixedClock(`2026-11-${String(10 + r).padStart(2, '0')}T10:00:00Z`),
      });
      if (!c.ok) throw new Error(c.error.code);
      history.push(c.value);
    });
    return history;
  });
}

/** JSON-like values with non-ASCII keys, nested arrays and objects, finite numbers. */
export const genJson: fc.Arbitrary<unknown> = fc.letrec((tie) => ({
  value: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    fc.constant(null),
    fc.boolean(),
    fc.double({ noNaN: true, noDefaultInfinity: true }),
    fc.string({ unit: 'grapheme' }),
    fc.array(tie('value'), { maxLength: 4 }),
    fc.dictionary(fc.string({ unit: 'grapheme', maxLength: 6 }).filter((k) => k !== '__proto__'), tie('value'), { maxKeys: 4 }),
  ),
})).value;
