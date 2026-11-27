/**
 * route-form-compare correctness properties P-RF1 to P-RF10 (design.md "Correctness properties").
 * The section 2a tables and the "blank" and "foreign character" predicates are written here from
 * docs/MERGE_SEMANTICS.md, never taken from the code under test.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  applyResolutions,
  canonicalise,
  diffCommits,
  exportCaseFile,
  fixedClock,
  FORM_TEXTS,
  fromFhirBundle,
  importCaseFile,
  mergeSources,
  normaliseItem,
  normaliseSourceList,
  parseForm,
  parseRoute,
  renderRaw,
  ROUTE_TEXTS,
  sha256Hex,
  toFhirBundle,
  validateResolution,
  type CaseState,
  type Commit,
  type ConflictId,
  type Decision,
  type MedEntry,
  type MergeResult,
  type RawItem,
  type RawSourceList,
  type Resolution,
  type SourceList,
} from '@core';
import { formulary } from '../helpers/data';
import { runs } from '../helpers/fc';
import { genBase, genChain, genFormularyItem, genLegacySourceLists, genMessyCase, genNormalisedLegacySourceLists, genSourceLists, genValidDecision } from '../helpers/gen';

const opts = () => ({ numRuns: runs(), verbose: 1 as const });

// ------------------------------------------------------------------ section 2a, typed by hand

const FORMS: Record<string, string[]> = {
  tablet: ['tablet', 'tablets', 'tab', 'tabs'],
  capsule: ['capsule', 'capsules', 'cap', 'caps'],
  inhaler: ['inhaler', 'inhalers', 'puffer', 'mdi', 'metered dose inhaler'],
  injection: ['injection', 'inj'],
  syrup: ['syrup'],
  'oral-solution': ['oral solution', 'solution'],
  'oral-suspension': ['oral suspension', 'suspension'],
  cream: ['cream'],
  ointment: ['ointment', 'oint'],
  'eye-drops': ['eye drops', 'eye drop'],
  patch: ['patch', 'patches'],
};
const ROUTES: Record<string, string[]> = {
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
const TABLES = { form: FORMS, route: ROUTES } as const;
type Field = keyof typeof TABLES;
const read = (field: Field, text: string | undefined) => {
  const r = field === 'form' ? parseForm(text) : parseRoute(text);
  return { value: field === 'form' ? (r as { form?: string }).form : (r as { route?: string }).route, issue: r.issue };
};
const ISSUE = { form: 'UNPARSED_FORM', route: 'UNPARSED_ROUTE' } as const;

// Independent predicates, per code point, from the definitions in section 2a and requirement 1.3, 1.4.
const isLMN = (ch: string) => /^[\p{L}\p{M}\p{N}]$/u.test(ch);
const isAsciiAlnum = (ch: string) => /^[A-Za-z0-9]$/.test(ch);
const hasForeign = (t: string) => [...t].some((ch) => isLMN(ch) && !isAsciiAlnum(ch));
const isBlank = (t: string) => ![...t].some(isLMN);
/** The words of a text with no foreign character: its ASCII letter and digit runs, lower-cased. */
const words = (t: string) => (t.match(/[A-Za-z0-9]+/g) ?? []).map((w) => w.toLowerCase()).join(' ');
const wordFor = (field: Field, t: string) => Object.keys(TABLES[field]).find((w) => TABLES[field][w]?.includes(words(t)));

// ------------------------------------------------------------------ generators

/** Separators: characters that are not letters, marks or numbers, ASCII and not. */
const genSep = fc.constantFrom(' ', '-', '_', '/', '.', ',', ';', ':', '(', ')', '*', '+', '#', '\t', '\n', '\u00A0', '\u2013', '\u00B7', '\u2026', '\u2605');
const genSeps = (min: number) => fc.array(genSep, { minLength: min, maxLength: 3 }).map((a) => a.join(''));
/** An accepted text for the word, in any case, with runs of separators between and around its tokens (1.8). */
function genAcceptedText(field: Field, word: string): fc.Arbitrary<string> {
  return fc.constantFrom(...(TABLES[field][word] ?? [])).chain((text) => {
    const toks = text.split(' ');
    return fc.tuple(genSeps(0), fc.array(genSeps(1), { minLength: toks.length - 1, maxLength: toks.length - 1 }), genSeps(0), genMessyCase(toks.join('\u0000')))
      .map(([lead, mids, tail, cased]) => lead + cased.split('\u0000').map((p, i) => p + (mids[i] ?? '')).join('') + tail);
  });
}
const genWordText = (field: Field) => fc.constantFrom(...Object.keys(TABLES[field])).chain((w) => genAcceptedText(field, w).map((text) => ({ word: w, text })));
const FOREIGN = ['é', 'Р', 'о', '錠', '２', 'ı', '\u212A', 'а', 'ß', 'ü', 'ﬁ', '\u0301', '٣', 'Ⅳ'];
/** Arbitrary text: graphemes, any code point, symbol-only, fullwidth, combining marks, accepted texts with a foreign character. */
const genAnyText = (field: Field): fc.Arbitrary<string> =>
  fc.oneof(
    fc.string({ unit: 'grapheme', maxLength: 20 }),
    fc.string({ unit: 'binary', maxLength: 20 }),
    fc.array(genSep, { maxLength: 6 }).map((a) => a.join('')),
    genWordText(field).map(({ text }) => text.replace(/[A-Za-z0-9]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0))),
    fc.tuple(genWordText(field), fc.constantFrom(...FOREIGN), fc.nat()).map(([{ text }, f, at]) => text.slice(0, at % (text.length + 1)) + f + text.slice(at % (text.length + 1))),
    genWordText(field).map(({ text }) => text),
    fc.string({ unit: 'grapheme-ascii', maxLength: 30 }),
    fc.string({ unit: 'grapheme-ascii', minLength: 2000, maxLength: 3000 }),
  );

function merge(sources: SourceList[], base: Commit | null = null): MergeResult {
  const r = mergeSources(sources, base);
  if (!r.ok) throw new Error(r.error.code);
  return r.value;
}
const sameValue = (a: unknown, b: unknown) => JSON.stringify(a ?? '-') === JSON.stringify(b ?? '-');
const sameFive = (a: MedEntry, b: MedEntry) => (['strength', 'frequency', 'status', 'form', 'route'] as const).every((f) => sameValue(a[f], b[f]));

describe('route-form-compare properties', () => {
  // Validates: route-form-compare 1.2, 1.8
  it('P-RF1 vocabulary reading', () => {
    expect(FORM_TEXTS).toEqual(FORMS);
    expect(ROUTE_TEXTS).toEqual(ROUTES);
    fc.assert(
      fc.property(fc.constantFrom<Field>('form', 'route').chain((f) => genWordText(f).map((x) => ({ field: f, ...x }))), genFormularyItem, ({ field, word, text }, item) => {
        expect(read(field, text)).toEqual({ value: word, issue: undefined });
        const raw: RawItem = { name: item.aliases[0] ?? item.display, strength: '5 mg', frequency: 'OD', [field]: text };
        const { entry } = normaliseItem(raw, formulary);
        expect(entry[field]).toBe(word);
        expect(entry.flags).not.toContain(ISSUE[field]);
      }),
      opts(),
    );
  });

  // Validates: route-form-compare 1.1, 1.3, 1.4, 1.9
  it('P-RF2 honest reading', () => {
    fc.assert(
      fc.property(
        fc.constantFrom<Field>('form', 'route').chain((f) => fc.tuple(fc.constant(f), fc.option(genAnyText(f), { nil: undefined, freq: 6 }))),
        genFormularyItem,
        fc.boolean(),
        ([field, text], item, useDisplay) => {
          let r: ReturnType<typeof read> | undefined;
          expect(() => { r = read(field, text); }).not.toThrow();
          const words2a = Object.keys(TABLES[field]);
          expect(r?.value === undefined || words2a.includes(r.value)).toBe(true);
          if (text === undefined || isBlank(text)) expect(r).toEqual({ value: undefined, issue: undefined });
          else if (hasForeign(text)) expect(r).toEqual({ value: undefined, issue: ISSUE[field] });
          else {
            const w = wordFor(field, text);
            expect(r).toEqual(w === undefined ? { value: undefined, issue: ISSUE[field] } : { value: w, issue: undefined });
          }
          // Through the normaliser, on any formulary item, named so that its name may hold a form word.
          const raw: RawItem = { name: useDisplay ? item.display : (item.aliases[0] ?? item.display), strength: '5 mg', frequency: 'OD', ...(text === undefined ? {} : { [field]: text }) };
          const { entry, issues } = normaliseItem(raw, formulary, 3);
          if (r?.value === undefined) expect(field in entry).toBe(false);
          else expect(entry[field]).toBe(r.value);
          const unparsed = issues.filter((i) => i.code === ISSUE[field]);
          expect(unparsed).toEqual(r?.issue ? [{ code: ISSUE[field], itemIndex: 3, field, text }] : []);
          if (text === undefined) expect(field in entry).toBe(false);
        },
      ),
      opts(),
    );
  });

  // Validates: route-form-compare 1.5, 1.6
  it('P-RF3 formulary flag', () => {
    fc.assert(
      fc.property(genFormularyItem, fc.option(genWordText('form'), { nil: undefined }), fc.option(genWordText('route'), { nil: undefined }), (item, fo, ro) => {
        // name and form text both name the item, so the mapping cannot move away from it
        const raw: RawItem = { name: item.aliases[0] ?? item.display, strength: '5 mg', frequency: 'OD', ...(fo ? { form: fo.text } : {}), ...(ro ? { route: ro.text } : {}) };
        const { entry, issues } = normaliseItem(raw, formulary);
        if (entry.drugKey !== item.id) return; // a form text that is also part of another alias; mapping is not this property
        expect(entry.form).toBe(fo?.word);
        expect(entry.route).toBe(ro?.word);
        expect(entry.flags.includes('FORM_NOT_IN_FORMULARY')).toBe(fo !== undefined && fo.word !== item.form);
        expect(entry.flags.includes('ROUTE_NOT_IN_FORMULARY')).toBe(ro !== undefined && ro.word !== item.route);
        expect(issues.every((i) => i.code !== 'DUPLICATE_DRUG')).toBe(true);
        // non-blocking: the list stays valid
        expect(normaliseSourceList({ id: 's', label: 's', kind: 'prescriber', asOf: '2026-11-01', items: [raw] }, formulary).list.valid).toBe(true);
      }),
      opts(),
    );
  });

  // Validates: route-form-compare 1.7
  it('P-RF4 route does not move mapping', () => {
    const genName = fc.oneof(genFormularyItem.map((i) => i.aliases[0] ?? i.display), genFormularyItem.map((i) => i.display), fc.string({ maxLength: 20 }));
    fc.assert(
      fc.property(
        fc.record({ name: genName, form: fc.option(genAnyText('form'), { nil: undefined }), strength: fc.option(fc.constantFrom('5 mg', '500mg', '0.5 g', 'x'), { nil: undefined }), frequency: fc.option(fc.constantFrom('BD', 'od', 'prn', 'qqq'), { nil: undefined }), status: fc.option(fc.constantFrom('stopped', 'held', 'zz'), { nil: undefined }) }, { requiredKeys: ['name'] }),
        fc.oneof(genAnyText('route'), genFormularyItem.map((i) => i.aliases[0] ?? ''), genWordText('form').map((x) => x.text)),
        (item, route) => {
          const a = normaliseItem(item as RawItem, formulary).entry;
          const b = normaliseItem({ ...(item as RawItem), route }, formulary).entry;
          expect([b.drugKey, b.strength, b.frequency, b.status]).toEqual([a.drugKey, a.strength, a.frequency, a.status]);
        },
      ),
      opts(),
    );
  });

  // Validates: route-form-compare 3.1, 3.2, 3.3, 3.5
  it('P-RF5 unanimity over five fields', () => {
    fc.assert(
      fc.property(genSourceLists, (sources) => {
        const m = merge(sources);
        const keys = [...new Set(sources.flatMap((s) => s.entries.map((e) => e.drugKey)))];
        const cleanKeys = new Set(m.clean.map((c) => c.entry.drugKey));
        for (const k of keys) {
          const listing = sources.flatMap((s) => s.entries.filter((e) => e.drugKey === k).map((e) => ({ id: s.id, e })));
          const first = listing[0]?.e;
          const unanimous = listing.length === sources.length && first !== undefined && listing.every((x) => sameFive(x.e, first));
          expect(cleanKeys.has(k), k).toBe(unanimous);
          expect(cleanKeys.has(k) && m.conflicts.some((c) => c.drugKey === k)).toBe(false);
          for (const field of ['form', 'route'] as const) {
            const differ = new Set(listing.map((x) => x.e[field] ?? '-')).size > 1;
            const c = m.conflicts.find((x) => x.id === `${k}::${field.toUpperCase()}`);
            expect(c !== undefined, `${k} ${field}`).toBe(differ);
            if (c) expect(c.claims.map((x) => x.source)).toEqual(listing.map((x) => x.id).sort());
          }
        }
      }),
      opts(),
    );
  });

  // Validates: route-form-compare 3.4, 3.6, 3.7
  it('P-RF6 order and base independence', () => {
    const ORDER = ['OMISSION', 'DOSE', 'FREQUENCY', 'STATUS', 'FORM', 'ROUTE'];
    fc.assert(
      fc.property(genSourceLists.chain((s) => fc.tuple(fc.constant(s), fc.shuffledSubarray(s, { minLength: s.length, maxLength: s.length }))), genBase, genBase, ([a, b], b1, b2) => {
        const m = merge(a);
        expect(merge(b)).toEqual(m);
        expect(merge(a, b1).conflicts).toEqual(m.conflicts);
        expect(merge(a, b2).conflicts).toEqual(m.conflicts);
        for (const k of new Set(m.conflicts.map((c) => c.drugKey))) {
          const kinds = m.conflicts.filter((c) => c.drugKey === k).map((c) => ORDER.indexOf(c.kind));
          expect(kinds).toEqual([...kinds].sort((x, y) => x - y));
        }
      }),
      opts(),
    );
  });

  // Validates: route-form-compare 4.3, 4.4
  it('P-RF7 no invented form or route', () => {
    // Valid decisions for a random subset of conflicts, some first escalated by a clinician and then decided
    // by a pharmacist (merge-engine 7.2), recorded through validateResolution as the app does.
    const genCase = genSourceLists.chain((sources) => {
      const m = merge(sources);
      return fc.tuple(fc.constant(sources), fc.constant(m), fc.tuple(...m.conflicts.map((c) => fc.tuple(genValidDecision(c), fc.nat(3)))));
    });
    fc.assert(
      fc.property(genCase, ([sources, m, picks]) => {
        const rs: Resolution[] = [];
        const rec = (conflictId: ConflictId, decision: Decision, reasonCode: Resolution['reasonCode'], role: 'clinician' | 'pharmacist') => {
          const r = validateResolution(m, rs, { conflictId, decision, reasonCode, by: { role }, at: 't' });
          if (!r.ok) throw new Error(`${conflictId}: ${r.error.code}`);
          rs.push(r.value);
        };
        m.conflicts.forEach((c, i) => {
          const [pick, mode] = picks[i] ?? [];
          if (!pick || mode === 0) return; // left open
          if (mode === 1) rec(c.id, { type: 'escalate' }, 'NEEDS_PHARMACIST_REVIEW', 'clinician');
          if (mode !== 3) rec(c.id, pick.decision, pick.reasonCode, mode === 1 ? 'pharmacist' : 'clinician');
          else rec(c.id, { type: 'escalate' }, 'NEEDS_PHARMACIST_REVIEW', 'clinician'); // still escalated
        });
        const draft = applyResolutions(m, rs);
        const typed = (k: string, field: 'form' | 'route') => rs.filter((r) => r.conflictId === `${k}::${field.toUpperCase()}` && r.decision.type === 'custom').map((r) => (r.decision as { value: unknown }).value);
        for (const entry of draft.entries) {
          const listing = sources.flatMap((s) => s.entries.filter((e) => e.drugKey === entry.drugKey));
          for (const field of ['form', 'route'] as const) {
            const held = listing.map((e) => e[field]);
            const ok = held.some((v) => v === entry[field]) || typed(entry.drugKey, field).includes(entry[field]);
            expect(ok, `${entry.drugKey}.${field} = ${String(entry[field])}`).toBe(true);
            if (held.every((v) => v === undefined) && !typed(entry.drugKey, field).length) expect(field in entry).toBe(false);
            const id = `${entry.drugKey}::${field.toUpperCase()}`;
            const eff = draft.effective.find((r) => r.conflictId === id);
            // Where the listing sources disagree, the value came from a person: a decided conflict, never a default.
            if (m.conflicts.some((c) => c.id === id)) expect(eff?.decision.type === 'choose' || eff?.decision.type === 'custom', id).toBe(true);
            if (eff?.decision.type === 'custom') expect(entry[field]).toBe(eff.decision.value);
            if (eff?.decision.type === 'choose') {
              const chosen = eff.decision.source;
              const claim = sources.find((s) => s.id === chosen)?.entries.find((e) => e.drugKey === entry.drugKey);
              expect(entry[field]).toBe(claim?.[field]);
              if (claim?.[field] === undefined) expect(field in entry).toBe(false);
            }
          }
        }
      }),
      opts(),
    );
  });

  // Validates: route-form-compare 2.3, 2.4
  it('P-RF8 legacy hash stability', () => {
    fc.assert(
      fc.property(genChain({ min: 1, max: 4 }, genLegacySourceLists), (history) => {
        for (const c of history) {
          const text = canonicalise(c);
          expect(text.ok && !/"(form|route)":/.test(text.value)).toBe(true);
          const pre = {
            parentId: c.parentId, message: c.message, author: c.author, at: c.at,
            entries: c.entries.map((e) => ({ drugKey: e.drugKey, displayName: e.displayName, strength: e.strength, frequency: e.frequency, status: e.status, flags: e.flags })),
            resolutions: c.resolutions, agreements: c.agreements, sourcesSeen: c.sourcesSeen,
          };
          const body = canonicalise(pre);
          expect(body.ok && sha256Hex(body.value)).toBe(c.id);
        }
      }),
      opts(),
    );
  });

  // Validates: route-form-compare 2.3, 2.4
  it('P-RF8 legacy hash stability, chains built from normalised raw items', () => {
    // Raw items whose form and route are absent, blank, foreign or unmatched (all read as not stated), through
    // normaliseSourceList, so a not-stated value stored by the normaliser is covered, not only the merge.
    fc.assert(
      fc.property(genChain({ min: 1, max: 4 }, genNormalisedLegacySourceLists), (history) => {
        for (const c of history) {
          const text = canonicalise(c);
          expect(text.ok && !/"(form|route)":/.test(text.value)).toBe(true);
          const pre = {
            parentId: c.parentId, message: c.message, author: c.author, at: c.at,
            entries: c.entries.map((e) => ({ drugKey: e.drugKey, displayName: e.displayName, strength: e.strength, frequency: e.frequency, status: e.status, flags: e.flags })),
            resolutions: c.resolutions, agreements: c.agreements, sourcesSeen: c.sourcesSeen,
          };
          const body = canonicalise(pre);
          expect(body.ok && sha256Hex(body.value)).toBe(c.id);
        }
      }),
      opts(),
    );
  });

  // Validates: route-form-compare 5.3, 5.6
  it('P-RF9 round trips', () => {
    // Raw route as written, any string up to the case-file string limit (2,000 characters).
    const genRawRoute = fc.option(fc.oneof(fc.string({ unit: 'grapheme', maxLength: 20 }), fc.string({ unit: 'binary', maxLength: 20 }), genWordText('route').map((x) => x.text), fc.constantFrom('per os', 'не oral', '', '  PO  ')), { nil: undefined, freq: 3 });
    const genRaw: fc.Arbitrary<RawSourceList[]> = genSourceLists.chain((lists) =>
      fc.tuple(...lists.map((l) => fc.array(genRawRoute, { minLength: l.entries.length, maxLength: l.entries.length }).map((routes): RawSourceList => ({
        id: l.id, label: l.label, kind: l.kind, asOf: l.asOf,
        items: l.entries.map((e, i) => { const r = renderRaw(e); const extra = routes[i]; return extra === undefined ? r : { ...r, route: extra }; }),
      })))),
    );
    // Escalations on FORM and ROUTE ids that follow merge-engine 7.2: after an escalate, only a pharmacist decides.
    const genEvents: fc.Arbitrary<Resolution[]> = fc.array(fc.record({
      conflictId: fc.constantFrom('aspirin-tab::FORM', 'metformin-tab::ROUTE', 'unmapped:x::FORM'),
      decision: fc.constantFrom<Decision>({ type: 'escalate' }, { type: 'choose', source: 'gp' }, { type: 'custom', value: 'oral-suspension' }, { type: 'custom', value: 'inhaled' }),
      clinician: fc.boolean(),
    }), { maxLength: 6 }).map((xs) => {
      const escalated = new Set<string>();
      return xs.map((x, i): Resolution => {
        const role = escalated.has(x.conflictId) || !x.clinician ? 'pharmacist' : 'clinician';
        if (x.decision.type === 'escalate') escalated.add(x.conflictId);
        return { seq: 100 + i, conflictId: x.conflictId as ConflictId, decision: x.decision, reasonCode: x.decision.type === 'escalate' ? 'NEEDS_PHARMACIST_REVIEW' : 'CLINICAL_JUDGEMENT', by: { role }, at: '2026-11-20T10:00:00Z' };
      });
    });
    fc.assert(
      fc.property(genRaw, genChain({ min: 0, max: 3 }), genEvents, (rawSources, history, resolutions) => {
        const s: CaseState = { scenarioId: null, patient: { label: 'Sample Patient D', age: 50, sex: 'F' }, syntheticNotice: 'SYNTHETIC DATA. Not for clinical use.', rawSources, history, resolutions };
        const back = importCaseFile(exportCaseFile(s, fixedClock('2026-11-20T10:05:00Z')));
        expect(back).toStrictEqual({ ok: true, value: s });
        for (const c of history) {
          const r = fromFhirBundle(JSON.parse(JSON.stringify(toFhirBundle(c, { patientLabel: 'Sample Patient D' }))));
          expect(r.ok).toBe(true);
          const fr = (e: MedEntry) => [e.drugKey, 'form' in e ? e.form : '-', 'route' in e ? e.route : '-'];
          if (r.ok) expect(r.value.map(fr)).toEqual(c.entries.map(fr));
        }
      }),
      opts(),
    );
  });

  // Validates: route-form-compare 5.1, 5.2
  it('P-RF10 diff sensitivity', () => {
    const genChange = fc.tuple(genChain({ min: 1, max: 1 }), fc.nat(), fc.constantFrom<'form' | 'route'>('form', 'route'), fc.nat());
    fc.assert(
      fc.property(genChange, ([[c], pick, field, v]) => {
        if (!c || c.entries.length === 0) return;
        const i = pick % c.entries.length;
        const e = c.entries[i];
        if (!e) return;
        const options = field === 'form' ? [undefined, 'tablet', 'capsule', 'syrup'] : [undefined, 'oral', 'inhaled', 'rectal'];
        const others = options.filter((o) => o !== e[field]);
        const to = others[v % others.length];
        const { [field]: _old, ...rest } = e;
        void _old;
        const changed: MedEntry = { ...rest, ...(to === undefined ? {} : { [field]: to }) } as MedEntry;
        const next: Commit = { ...c, entries: c.entries.map((x, j) => (j === i ? changed : x)) };
        expect(diffCommits(c, next)).toEqual({ added: [], removed: [], changed: [{ drugKey: e.drugKey, field, from: String(e[field] ?? null), to: String(to ?? null) }] });
        expect(diffCommits(c, { ...c, entries: c.entries.map((x) => ({ ...x })) })).toEqual({ added: [], removed: [], changed: [] });
      }),
      opts(),
    );
  });
});
