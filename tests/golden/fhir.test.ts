import { describe, expect, it } from 'vitest';
import {
  applyResolutions,
  commitDraft,
  fixedClock,
  fromFhirBundle,
  mergeSources,
  normaliseSourceList,
  replayPriorCommits,
  SYNTHETIC_TAG,
  toFhirBundle,
  validateResolution,
  type Commit,
  type ConflictId,
  type Decision,
  type Resolution,
} from '@core';
import { formulary, heroAfterCommit, scenarios } from '../helpers/data';

function bundle() {
  const { commit } = heroAfterCommit();
  return { commit, b: toFhirBundle(commit, { patientLabel: 'Sample Patient A' }) };
}

function res(b: ReturnType<typeof toFhirBundle>, key: string) {
  const r = b.entry.find((e) => e.resource.medicationCodeableConcept.coding?.[0]?.code === key)?.resource;
  if (!r) throw new Error(`no resource for ${key}`);
  return r;
}

describe('golden: FHIR bundle from the hero demo commit', () => {
  // Validates: interop-export 3.1, 3.2, 3.3, 3.9
  it('has nine tagged MedicationStatements with commit-derived ids, in drugKey order', () => {
    const { commit, b } = bundle();
    expect(b.resourceType).toBe('Bundle');
    expect(b.type).toBe('collection');
    expect(b.meta.tag).toEqual([SYNTHETIC_TAG]);
    expect(b.identifier).toEqual({ system: 'urn:medgit:commit', value: commit.id });
    expect(b.timestamp).toBe(commit.at);
    expect(b.entry).toHaveLength(9);
    const short = commit.id.slice(0, 7);
    for (const e of b.entry) {
      expect(e.resource.resourceType).toBe('MedicationStatement');
      expect(e.resource.meta.tag).toEqual([SYNTHETIC_TAG]);
      expect(e.resource.id.startsWith(`${short}-`)).toBe(true);
      expect(e.fullUrl).toBe(`urn:medgit:${e.resource.id}`);
      expect(e.resource.dateAsserted).toBe(commit.at);
      expect(e.resource.subject.display).toBe('Sample Patient A');
    }
    const keys = b.entry.map((e) => e.resource.medicationCodeableConcept.coding?.[0]?.code);
    expect(keys).toEqual([...keys].sort());
  });

  // Validates: interop-export 3.4, 3.5, 3.6, 3.7, 3.8
  it('exports status, strength, timing and reasons as specified', () => {
    const { b } = bundle();
    expect(res(b, 'aspirin-tab').status).toBe('stopped');
    expect(res(b, 'salbutamol-inhaler').dosage?.[0]?.asNeededBoolean).toBe(true);
    expect(res(b, 'salbutamol-inhaler').dosage?.[0]?.timing).toBeUndefined();
    expect(res(b, 'cotrimoxazole-tab').extension?.[0]).toEqual({ url: 'urn:medgit:ext:strength', valueString: '800/160 mg' });
    expect(res(b, 'metformin-tab').dosage?.[0]).toEqual({
      text: '500 mg, 2/day',
      timing: { repeat: { frequency: 2, period: 1, periodUnit: 'd' } },
      asNeededBoolean: false,
    });
    expect(res(b, 'metformin-tab').note?.[0]?.text).toBe('Decided: Confirmed with patient');
    expect(res(b, 'atorvastatin-tab').note?.[0]?.text).toBe('Agreed by all sources');
    expect(res(b, 'atorvastatin-tab').medicationCodeableConcept).toEqual({
      coding: [{ system: 'urn:medgit:formulary', code: 'atorvastatin-tab', display: 'Atorvastatin tablet' }],
      text: 'Atorvastatin tablet',
    });
  });

  // Validates: route-form-compare 5.5, 2.4
  it('a legacy commit gives no form extension and no route', () => {
    const { b } = bundle();
    const text = JSON.stringify(b);
    expect(text).not.toContain('urn:medgit:ext:form');
    expect(text).not.toContain('"route"');
  });

  // Validates: interop-export 3.10, 4.1
  it('is deterministic and reads back to the same values', () => {
    const { commit, b } = bundle();
    expect(toFhirBundle(commit, { patientLabel: 'Sample Patient A' })).toEqual(b);
    const back = fromFhirBundle(JSON.parse(JSON.stringify(b)));
    expect(back.ok).toBe(true);
    if (back.ok) {
      expect(back.value.map((e) => ({ k: e.drugKey, s: e.strength, f: e.frequency, st: e.status }))).toEqual(
        commit.entries.map((e) => ({ k: e.drugKey, s: e.strength, f: e.frequency, st: e.status })),
      );
    }
  });
});

/** Paths of own keys whose value is undefined, anywhere in the value (written for this test, not from the code). */
function undefinedKeys(v: unknown, path = ''): string[] {
  if (v === null || typeof v !== 'object') return [];
  return Object.entries(v).flatMap(([k, x]) => (x === undefined ? [`${path}.${k}`] : undefinedKeys(x, `${path}.${k}`)));
}

// Typed by hand from route-form-compare 5.5, 5.6 and design.md ("History, case file, FHIR").
const ROUTE_ORAL = { coding: [{ system: 'urn:medgit:route', code: 'oral', display: 'oral' }], text: 'oral' };

/** The route-form fixture decided and signed off: amoxicillin capsule, omeprazole oral, paracetamol tablet, salbutamol oral. */
function decidedFixture(): Commit {
  const sc = scenarios.find((s) => s.id === 'route-form');
  if (!sc) throw new Error('route-form scenario missing');
  const m = mergeSources(sc.sources.map((s) => normaliseSourceList(s, formulary).list), null);
  if (!m.ok) throw new Error(m.error.code);
  const rs: Resolution[] = [];
  const steps: [string, Decision][] = [
    ['amoxicillin-cap::FORM', { type: 'choose', source: 'hospital' }],
    ['omeprazole-cap::ROUTE', { type: 'choose', source: 'hospital' }],
    ['paracetamol-tab::OMISSION', { type: 'include' }],
    ['paracetamol-tab::FORM', { type: 'custom', value: 'tablet' }],
    ['salbutamol-inhaler::ROUTE', { type: 'choose', source: 'pharmacy' }],
  ];
  for (const [id, decision] of steps) {
    const r = validateResolution(m.value, rs, { conflictId: id as ConflictId, decision, reasonCode: 'PER_DISCHARGE_SUMMARY', by: { role: 'pharmacist' }, at: '2026-11-20T09:00:00Z' });
    if (!r.ok) throw new Error(`${id}: ${r.error.code}`);
    rs.push(r.value);
  }
  const c = commitDraft({ merge: m.value, draft: applyResolutions(m.value, rs), parent: null, message: 'Decided', author: { role: 'pharmacist' }, clock: fixedClock('2026-11-20T10:00:00Z') });
  if (!c.ok) throw new Error(c.error.code);
  return c.value;
}

describe('golden: FHIR bundle with form and route (route-form-compare 5.5, 5.6)', () => {
  // Validates: route-form-compare 5.5
  it('a stated form is an extension after the strength one; a stated route is dosage[0].route; each omitted when not stated', () => {
    const b = toFhirBundle(decidedFixture(), { patientLabel: 'Sample Patient D' });
    const r = (key: string) => res(b, key);
    expect(r('metformin-tab').extension).toEqual([
      { url: 'urn:medgit:ext:strength', valueString: '500 mg' },
      { url: 'urn:medgit:ext:form', valueString: 'tablet' },
    ]);
    expect(r('metformin-tab').dosage).toEqual([
      { text: '500 mg, 2/day', timing: { repeat: { frequency: 2, period: 1, periodUnit: 'd' } }, asNeededBoolean: false, route: ROUTE_ORAL },
    ]);
    expect(r('amoxicillin-cap').extension).toEqual([
      { url: 'urn:medgit:ext:strength', valueString: '500 mg' },
      { url: 'urn:medgit:ext:form', valueString: 'capsule' },
    ]);
    expect(r('amoxicillin-cap').dosage).toEqual([{ text: '500 mg, 3/day', timing: { repeat: { frequency: 3, period: 1, periodUnit: 'd' } }, asNeededBoolean: false }]);
    expect(r('omeprazole-cap').extension).toEqual([{ url: 'urn:medgit:ext:strength', valueString: '20 mg' }]);
    expect(r('omeprazole-cap').dosage?.[0]?.route).toEqual(ROUTE_ORAL);
    expect(r('paracetamol-tab').extension?.[1]).toEqual({ url: 'urn:medgit:ext:form', valueString: 'tablet' });
    expect(r('salbutamol-inhaler').extension?.[1]).toEqual({ url: 'urn:medgit:ext:form', valueString: 'inhaler' });
    expect(r('salbutamol-inhaler').dosage).toEqual([{ text: '100 mcg, prn', asNeededBoolean: true, route: ROUTE_ORAL }]);
    for (const key of ['atorvastatin-tab', 'prednisolone-tab']) {
      expect(r(key).extension, key).toEqual([{ url: 'urn:medgit:ext:strength', valueString: key === 'atorvastatin-tab' ? '20 mg' : '5 mg' }]);
      const d0 = r(key).dosage?.[0];
      expect(d0 !== undefined && !('route' in d0), key).toBe(true);
    }
    // No null, no empty string and no undefined-valued key anywhere in the bundle object.
    expect(JSON.stringify(b)).not.toMatch(/null|""/);
    expect(undefinedKeys(b)).toEqual([]);
  });

  // Validates: route-form-compare 5.5
  it('an entry with a route and no other dosage content still gives dosage[0], holding only the route', () => {
    const [c] = replayPriorCommits([{ message: 'Route only', author: { role: 'clinician' }, at: '2026-11-01T09:00:00Z', items: [{ name: 'Omeprazole', route: 'PO' }] }], formulary);
    if (!c) throw new Error('one commit expected');
    expect(c.entries[0]).toMatchObject({ strength: null, frequency: null, route: 'oral' });
    const r = res(toFhirBundle(c, { patientLabel: 'Sample Patient D' }), 'omeprazole-cap');
    expect(r.dosage).toStrictEqual([{ route: ROUTE_ORAL }]);
    expect('extension' in r).toBe(false);
    expect(undefinedKeys(r)).toEqual([]);
  });

  // Validates: route-form-compare 5.6
  it('reads back the same form and route, absent where absent', () => {
    const commit = decidedFixture();
    const back = fromFhirBundle(JSON.parse(JSON.stringify(toFhirBundle(commit, { patientLabel: 'Sample Patient D' }))));
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    const pick = (e: { drugKey: string; form?: string; route?: string }) => [e.drugKey, 'form' in e ? e.form : '-', 'route' in e ? e.route : '-'];
    expect(back.value.map(pick)).toEqual(commit.entries.map(pick));
    expect(back.value.map(pick)).toEqual([
      ['amoxicillin-cap', 'capsule', '-'],
      ['atorvastatin-tab', '-', '-'],
      ['metformin-tab', 'tablet', 'oral'],
      ['omeprazole-cap', '-', 'oral'],
      ['paracetamol-tab', 'tablet', '-'],
      ['prednisolone-tab', '-', '-'],
      ['salbutamol-inhaler', 'inhaler', 'oral'],
    ]);
  });

  // Validates: route-form-compare 5.6
  it('a form or route that MedGit would not write is FHIR_INVALID, never repaired', () => {
    const base = JSON.parse(JSON.stringify(toFhirBundle(decidedFixture(), { patientLabel: 'Sample Patient D' }))) as { entry: { resource: Record<string, unknown> }[] };
    const metformin = base.entry.findIndex((e) => (e.resource.medicationCodeableConcept as { text: string }).text.startsWith('Metformin'));
    const edit = (f: (r: { extension: Record<string, unknown>[]; dosage: Record<string, unknown>[] }) => void) => {
      const b = structuredClone(base);
      f(b.entry[metformin]?.resource as never);
      return fromFhirBundle(b);
    };
    const formBad = { ok: false, error: { code: 'FHIR_INVALID', message: `entry[${metformin}] has a form that is not a MedGit form word` } };
    const routeBad = { ok: false, error: { code: 'FHIR_INVALID', message: `entry[${metformin}] has a route that is not a MedGit route word` } };
    for (const v of ['Tablet', 'tab', ' tablet', 'oral', '', null, 7]) expect(edit((r) => { (r.extension[1] as { valueString: unknown }).valueString = v; }), String(v)).toEqual(formBad);
    expect(edit((r) => { r.extension.push({ url: 'urn:medgit:ext:form', valueString: 'capsule' }); })).toEqual({ ok: false, error: { code: 'FHIR_INVALID', message: `entry[${metformin}] has more than one form extension` } });
    const setRoute = (route: unknown) => edit((r) => { (r.dosage[0] as { route: unknown }).route = route; });
    for (const code of ['PO', 'Oral', 'by mouth', 'tablet', '']) expect(setRoute({ coding: [{ system: 'urn:medgit:route', code, display: code }], text: code }), code).toEqual(routeBad);
    expect(setRoute({ coding: [{ system: 'http://snomed.info/sct', code: 'oral', display: 'oral' }], text: 'oral' })).toEqual(routeBad);
    expect(setRoute({ coding: [], text: 'oral' })).toEqual(routeBad);
    expect(setRoute({ text: 'oral' })).toEqual(routeBad);
    expect(setRoute(null)).toEqual(routeBad);
    const oral = { system: 'urn:medgit:route', code: 'oral', display: 'oral' };
    expect(setRoute({ coding: [oral, oral], text: 'oral' })).toEqual(routeBad);
    // The text and the display must say the same word as the code, as MedGit writes them.
    expect(setRoute({ coding: [oral], text: 'intravenous' })).toEqual(routeBad);
    expect(setRoute({ coding: [oral] })).toEqual(routeBad);
    expect(setRoute({ coding: [{ ...oral, display: 'intravenous' }], text: 'oral' })).toEqual(routeBad);
    expect(setRoute({ coding: [{ system: oral.system, code: 'oral' }], text: 'oral' })).toEqual(routeBad);
    // A route on any dosage but the first is not read; it is refused.
    expect(edit((r) => { r.dosage.push({ route: ROUTE_ORAL }); })).toEqual({ ok: false, error: { code: 'FHIR_INVALID', message: `entry[${metformin}] has a route outside dosage[0]` } });
  });
});
