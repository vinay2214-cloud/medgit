# Design: route-form-compare

## Overview
Two new readers in the normaliser, two new conflict kinds in the merge, and small extensions to resolution, history, case file, FHIR, markers and the chart. The rules are in `docs/MERGE_SEMANTICS.md` sections 2a, 3 and 8a; this file is the shape. The oracle is extended first (`docs/reference/ORACLE_PLAN.md`), and the golden fixture is written by hand before any TypeScript changes.

Order of work: oracle and fixture, legacy case-file fixture, types, readers, merge, decisions, history and interop, interface. Hero, clean and messy goldens must pass after every task; if one fails, the change is wrong, not the golden.

## Types (`src/core/types.ts`)
Order of work: the `IssueCode`, `ConflictKind` and custom `Decision` widenings land in tasks 5, 6 and 7; see the note under task 3 in tasks.md.
Exactly as in `docs/MERGE_SEMANTICS.md` section 2: `DoseForm`, `Route`, the four new `IssueCode`s, `MedEntry.form?` and `MedEntry.route?`, `RawItem.route?`, `ConflictKind` with `FORM` and `ROUTE`, the wider `custom` value, and the wider `CommitDiff.changed.field`.

Use `exactOptionalPropertyTypes`-style discipline even if the compiler flag is off: never write `form: undefined` into an object; build objects with a conditional spread (`...(form ? { form } : {})`) so the key is truly absent. `canonical.ts` already omits `undefined`, but an absent key is the contract (requirement 2.3), and `JSON.stringify` of a case file must not print it either.

## Normaliser
New files:
```
src/core/normalise/form.ts    FORM_TEXTS: Readonly<Record<DoseForm, readonly string[]>>, parseForm(text), formatForm(form)
src/core/normalise/route.ts   ROUTE_TEXTS: Readonly<Record<Route, readonly string[]>>, parseRoute(text), formatRoute(route)
```
`parseForm(text: string | undefined): { form?: DoseForm; issue?: 'UNPARSED_FORM' }`:
`text === undefined` returns `{}`. Then the foreign-character check on the raw text, before `norm()` or any case change: if the text contains a character in Unicode general category L, M or N other than ASCII a-z, A-Z and 0-9 (`hasForeignChar` in `text.ts`, a `u`-flag regex with Unicode property escapes; a lone surrogate is category Cs, never matches and never throws), return `{ issue: 'UNPARSED_FORM' }`; the text is never read around, so "не tablet" is not tablet. Otherwise `t = norm(text)` (unchanged); `t === ''` (no letter, mark or number of any script: only whitespace, punctuation and symbols) returns `{}`; a word whose list contains `t` returns `{ form: word }`; else `{ issue: 'UNPARSED_FORM' }`. Build a `Map<string, DoseForm>` once at module load and check at load that no accepted text appears under two words (throw: programmer error). `parseRoute` is the same.

`normaliseItem` changes, after mapping and strength:
- `form` from `parseForm(raw.form)`, `route` from `parseRoute(raw.route)`. Do not pass `raw.route` to `mapDrug` (requirement 1.7). `raw.form` still goes to `mapDrug` as before.
- If mapped and `form` is set and `form !== item.form`, add `FORM_NOT_IN_FORMULARY`; same for route. The formulary's `form` and `route` strings are vocabulary words today; `loadFormulary` gains a check that they are (`FORMULARY_INVALID` otherwise) so a future formulary edit cannot silently break the comparison.
- Issue records use `field: 'form' | 'route'`; widen `NormIssue['field']`.

`formatFormRoute(entry)` returns `${formatForm(entry.form)}|${formatRoute(entry.route)}`. `formatEntry` is not changed. `renderRaw` adds `form` and `route` (the words) only when stated, so P-N1 keeps holding and the new round trip holds.

## Merge
In `merge.ts` add `equalWord(a?: string, b?: string) = a === b` (both undefined is equal). Extend the field loop with `['FORM', 'form', equalWord]` and `['ROUTE', 'route', equalWord]`, and the kind order constant with `FORM: 4, ROUTE: 5`. `changeVsBase` compares all five. Nothing else changes; the claim shape is the same.

## Resolution and draft
- `validateResolution` step 3 (allowed types): FORM and ROUTE behave like DOSE.
- `isValidCustomValue(kind, value)`: FORM requires `typeof value === 'string'` and membership in `FORM_TEXTS` keys; ROUTE likewise.
- `applyResolutions`: the field table gains `form` and `route`. The decided value of `choose` is `claims.find(source).entry.form`, which may be undefined: then build the entry without the key.
- Markers: FORM and ROUTE blocks group by `formatForm` / `formatRoute`.

## History, case file, FHIR
- `diffCommits`: compare `form` and `route` after `status`, emitting value strings.
- `blame`: its "identical values" helper compares five fields.
- Case file guards: `isMedEntry` accepts optional `form` (must be a `DoseForm`) and `route` (must be a `Route`); `isRawItem` accepts optional `route` (string, at most 2,000 characters). Fresh objects are built with conditional spreads so absent stays absent.
- `toFhirBundle`: add the form extension after the strength extension; add `dosage[0].route = { coding: [{ system: 'urn:medgit:route', code: route, display: route }], text: route }` when stated. If the entry has a route but no other dosage content, still emit `dosage[0]` with only `route`. `dosage[0].text` is unchanged, so the existing FHIR golden assertions still hold.
- `fromFhirBundle`: reads form and route back only as `toFhirBundle` writes them, and returns `FHIR_INVALID` (never repairs) otherwise. Form: at most one extension with url `urn:medgit:ext:form`, whose `valueString` is exactly a `DoseForm` word; a second form extension or any other value is refused. Route: `dosage[0].route` must hold exactly one coding, of system `urn:medgit:route`, whose `code` is a `Route` word, and both that coding's `display` and the route's `text` must equal the code; a different `display` or `text`, another system, more than one coding or a word outside the vocabulary is refused. A `route` on any dosage other than `dosage[0]` is refused. No form extension and no `dosage[0].route` give an entry with the key absent.

## Interface
- `ValueCell` shows form and route, when stated, on a second quiet line under strength and frequency (`text-small`, ink-muted token). For a FORM or ROUTE conflict the claimant's form or route text carries the seam underline, and "Not stated" is shown where absent.
- `StatePill` and the row accessible name builder gain the kinds `FORM` ("Form") and `ROUTE` ("Route").
- `DecisionStrip` custom input for FORM and ROUTE is a labelled native `<select>` (like the frequency, status and reason inputs; `docs/DESIGN_SYSTEM.md` section 4), whose first option is the placeholder `strip.chooseForm` or `strip.chooseRoute` (no value) and whose other options are the vocabulary words with their copy-deck labels; no free text. Human decision after task 12: it replaced the shadcn `Select`, and `@radix-ui/react-select` was removed.
- Problems panel: four new copy entries.
- Reconciled list and History List lines (review-ui 7.1, 9.3, amended after task 12): `FormRouteWords` in `Primitives.tsx` shows both words on the line, each `cell.notStated` (italic) when absent, with sr-only field names. The line shows them when the entry states a form or route, or when the medicine has a FORM or ROUTE conflict (Reconciled list) or the commit decided one for it (History List); the rule is `showsFormRoute` in `state/selectors.ts`. The "Last changed" text is added under the same line.
- Limits note: replace the text from submission-polish with `copy.notice.limits` below.

### Copy deck additions (need the human to add them to `docs/UX_SPEC.md` first)
`docs/UX_SPEC.md` is a protected contract file. Task 0 asks the human to add these strings; the code then takes them from `src/ui/copy.ts`.

| Key | Text |
|---|---|
| kind.FORM | Form |
| kind.ROUTE | Route |
| cell.notStated | Not stated |
| issue.UNPARSED_FORM | The form could not be read. It is shown as not stated. |
| issue.UNPARSED_ROUTE | The route could not be read. It is shown as not stated. |
| issue.FORM_NOT_IN_FORMULARY | This list gives a different form from the formulary entry. The list's form is kept. |
| issue.ROUTE_NOT_IN_FORMULARY | This list gives a different route from the formulary entry. The list's route is kept. |
| notice.limits | Compares strength, frequency, status, dosage form and route, as written in each list. Form and route are not read from medicine names. Nothing else is checked. |
| form.tablet | Tablet |
| form.capsule | Capsule |
| form.inhaler | Inhaler |
| form.injection | Injection |
| form.syrup | Syrup |
| form.oral-solution | Oral solution |
| form.oral-suspension | Oral suspension |
| form.cream | Cream |
| form.ointment | Ointment |
| form.eye-drops | Eye drops |
| form.patch | Patch |
| route.oral | Oral |
| route.sublingual | Sublingual |
| route.inhaled | Inhaled |
| route.topical | Topical |
| route.transdermal | Transdermal |
| route.eye | Eye |
| route.rectal | Rectal |
| route.intravenous | Intravenous |
| route.intramuscular | Intramuscular |
| route.subcutaneous | Subcutaneous |

## Fixtures
- `data/scenarios/route-form.json`: scenario shape, `syntheticNotice`, patient "Sample Patient D", three sources (hospital, gp, pharmacy), no prior commits, empty `demoScript`, and an `expected` block typed by hand from `docs/MERGE_SEMANTICS.md` section 8a, plus `expected.formRoute` (`{ source: { drugKey: "<form>|<route>" } }`). It is the fourth Start scenario: `src/ui/data.ts` imports it, so the Start view lists Hero, Clean, Messy and Dosage form and route (review-ui 1.2). `scripts/validate-data.mjs` gains the kinds FORM and ROUTE and the optional `formRoute` block.
- `tests/fixtures/casefile-legacy-hero.json`: exported from the current build, before any code change in this spec, after running the hero demo script and committing. It is never regenerated.

## Correctness properties (fast-check)
Generators: extend `genSourceLists` so each entry gets a form from `{absent, tablet, capsule}` and a route from `{absent, oral, inhaled}` (absent with probability 0.5, to keep both agreement and disagreement common). `genFormText(word)` picks an accepted text for `word` and applies `genMessyCase` and random separators. `genAnyText` for junk.

- **P-RF1 Vocabulary reading.** For every word and every accepted text, with any case and separator change, the reader returns that word and no issue. Validates: route-form-compare 1.2, 1.8.
- **P-RF2 Honest reading.** For arbitrary strings (including non-Latin, accented, combining-mark, fullwidth and symbol-only text) and for absent fields, on any formulary item: the reader does not throw; the result is absent or a vocabulary word; a text that contains a foreign character (Unicode general category L, M or N other than ASCII a-z, A-Z and 0-9) gives absent plus `UNPARSED_FORM` / `UNPARSED_ROUTE`, even when an accepted text also appears in it; any other text that is not blank and matches no accepted text gives the same; an absent field, or a blank text (no letter, mark or number of any script: only whitespace, punctuation and symbols), gives absent and no issue; the entry's form is never set when the raw `form` field is absent, whatever the drug. The property decides "blank" and "contains a foreign character" with its own predicates, written in the test from these definitions; it must not use `norm() === ''`, `hasForeignChar` or any other code under test to decide them. Validates: route-form-compare 1.1, 1.3, 1.4, 1.9.
- **P-RF3 Formulary flag.** For any formulary item and any read form and route, `FORM_NOT_IN_FORMULARY` is present if and only if the form read differs from the item's form (same for route), the value read is kept, and the list stays valid. Validates: route-form-compare 1.5, 1.6.
- **P-RF4 Route does not move mapping.** For any raw item and any `route` text, the drugKey, strength, frequency and status equal those of the same item without `route`. Validates: route-form-compare 1.7.
- **P-RF5 Unanimity over five fields.** A drug is clean if and only if every source lists it and all five fields are equal; a FORM conflict exists if and only if the listing sources' forms (absent counted as a value) are not all equal, and its claims are exactly the listing sources; same for ROUTE; no drugKey is in both clean and a conflict. Validates: route-form-compare 3.1, 3.2, 3.3, 3.5.
- **P-RF6 Order and base independence.** Any permutation of the sources gives a deeply equal result; conflicts are deeply equal for base null and two generated bases with random forms and routes; within each drug, kinds follow OMISSION, DOSE, FREQUENCY, STATUS, FORM, ROUTE. Validates: route-form-compare 3.4, 3.6, 3.7.
- **P-RF7 No invented form or route.** For any sources and any valid decision sequence, every draft entry's form and route equals the value of a claimant, the shared value of the listing sources, or a typed `custom` value; if no source states a form for a drug, its draft entry has no `form` key. Validates: route-form-compare 4.3, 4.4.
- **P-RF8 Legacy hash stability.** For any generated chain of legacy entries, no canonical JSON contains `"form"` or `"route"`, and each commit id equals the SHA-256 of the canonical JSON of the commit rebuilt from the pre-spec field list. Validates: route-form-compare 2.3, 2.4.
- **P-RF9 Round trips.** For any generated state whose entries and raw items carry random forms and routes (including absent), case-file import of export is deep equal, and `fromFhirBundle(toFhirBundle(commit))` keeps form and route. Validates: route-form-compare 5.3, 5.6.
- **P-RF10 Diff sensitivity.** For any two commits that differ only in one drug's form or route, `diffCommits` reports exactly that one `changed` item with the right field; for equal values it reports nothing. Validates: route-form-compare 5.1, 5.2.

### Mutation audit (one per property; each must fail with a shrunk counterexample, then be reverted byte for byte)
| Property | Scratch mutation |
|---|---|
| P-RF1 | make the lookup skip `norm()` (case-sensitive raw text) |
| P-RF2 | fill an absent form from `item.form` |
| P-RF3 | compare the form read with `item.route` instead of `item.form` |
| P-RF4 | append `raw.route` to the text given to `mapDrug` |
| P-RF5 | treat an absent form as equal to any form |
| P-RF6 | decide FORM disagreement against the first source in input order only |
| P-RF7 | in `applyResolutions`, fill an open FORM conflict's form from the first claimant |
| P-RF8 | store a not-stated form as `form: null` |
| P-RF9 | drop `route` in `exportCaseFile` |
| P-RF10 | make `diffCommits` skip the route comparison |

Record each mutation, the counterexample and the restore in `docs/KIRO_LOG.md`, stating which tool ran it.

## Test matrix (every criterion)
| Criterion | Golden test | Property |
|---|---|---|
| 1.1 | `tests/golden/route-form.test.ts` (fixture: prednisolone and atorvastatin rows) | P-RF2 |
| 1.2, 1.8 | fixture metformin row | P-RF1 |
| 1.3 | fixture atorvastatin row | P-RF2 |
| 1.4 | fixture prednisolone row, issue record (index, field, text) | P-RF2 |
| 1.5, 1.6 | fixture amoxicillin, paracetamol, salbutamol rows; list `valid` | P-RF3 |
| 1.7 | | P-RF4 |
| 1.9 | | P-RF2 |
| 2.1 | `tests/golden/normalise.test.ts` (unchanged, must pass) | |
| 2.2 | fixture `expected.formRoute` | |
| 2.3, 2.4 | `tests/golden/history-hero.test.ts` canonical JSON has no `form`/`route` | P-RF8 |
| 3.1, 3.2, 3.3, 3.5 | fixture conflicts and clean | P-RF5 |
| 3.4, 3.6, 3.7 | fixture paracetamol order | P-RF6 |
| 3.8 | `tests/golden/merge.test.ts` (unchanged, must pass) | |
| 3.9 | `tests/golden/route-form.test.ts`, `reference.py --check` | |
| 4.1, 4.2, 4.5, 4.6 | `tests/golden/route-form-decisions.test.ts`: a fixed decision table on the fixture conflicts (each allowed and rejected decision, clinician blocked after escalate, exclude supersedes paracetamol FORM) | |
| 4.3, 4.4 | same file: choose pharmacy on `amoxicillin-cap::FORM` gives no `form` key | P-RF7 |
| 5.1, 5.2 | `tests/golden/route-form-history.test.ts`: commit the decided fixture twice with one form changed; fixed diff and blame | P-RF10 |
| 5.3, 5.4 | `tests/golden/casefile.test.ts` legacy fixture imports and verifies | P-RF9 |
| 5.5, 5.6 | `tests/golden/fhir.test.ts` new case: decided fixture bundle, fixed extension and route values | P-RF9 |
| 5.7 | exact-text markers for `amoxicillin-cap::FORM` and `salbutamol-inhaler::ROUTE` | |
| 6.1, 6.2, 6.3, 6.4 | `tests/ui/route-form.test.tsx` component goldens on the fixture; `e2e/route-form.spec.ts` with screenshots | |
| 6.5, 6.6 | `tests/ui/copy.test.ts`: fixed strings, banned-word scan | |
| 6.7 | `e2e/hero.spec.ts` (unchanged, must pass) | |

## Error handling
No new error codes. Readers are total. Malformed values in imports are `CASEFILE_INVALID` or `FHIR_INVALID` with a message naming the path, as today.
