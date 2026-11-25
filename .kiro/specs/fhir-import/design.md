# Design: fhir-import

## Overview
One new pure module, `src/core/fhirSource.ts`, turns the text of one bundle into a `RawSourceList`-shaped item list plus notices. A second pure function checks the patient across files. Everything after that is existing code: `normaliseSourceList`, `mergeSources`, the case-file exporter. The UI adds a dialog and a report.

Choosing raw items as the meeting point is the main design decision. The normaliser already turns missing or unreadable values into `null` plus an issue and never fills them in, and the merge already refuses invalid lists. Converting FHIR straight into `MedEntry` would need a second copy of those rules, which could drift.

`fromFhirBundle` (interop-export 4) stays as it is: it is a strict reader for MedGit's own export. `readFhirSource` is the tolerant reader for files from elsewhere.

## Types
```ts
type FhirProblem = 'TOO_LARGE' | 'NOT_JSON' | 'NOT_OBJECT' | 'NOT_BUNDLE' | 'NO_ENTRY_ARRAY' | 'TOO_MANY_ENTRIES'
                 | 'NO_MEDICATION_STATEMENTS' | 'NO_MEDICINE_NAME' | 'SEVERAL_PATIENTS_IN_FILE';
type FhirCrossProblem = 'DIFFERENT_PATIENTS';
type FhirNoticeCode = 'SKIPPED_RESOURCE' | 'DOSE_AMOUNT_NOT_READ' | 'TIMING_NOT_READ' | 'SEVERAL_DOSAGES'
                    | 'AS_NEEDED_AND_SCHEDULE' | 'DOSAGE_TEXT_NOT_READ' | 'STATUS_NOT_COMPARED' | 'STATUS_MISSING'
                    | 'TIMESTAMP_MISSING' | 'NO_SYNTHETIC_TAG' | 'PATIENT_NOT_CONFIRMED';
interface FhirNotice { code: FhirNoticeCode; file: number; statement?: number; entry?: number; value?: string }  // value: FHIR code, <= 40 chars
interface FhirSourceError { code: 'FHIR_SOURCE_INVALID'; problem: FhirProblem | FhirCrossProblem; files: number[]; statement?: number; entry?: number; value?: string }
interface ImportedSource {
  file: number;
  items: RawItem[];                 // one per MedicationStatement, bundle order
  statementEntries: number[];       // entry number of each item, for the report
  asOf: string;                     // Bundle.timestamp or 'not stated'
  subjectKeys: SubjectKey[];        // distinct, sorted
  notices: FhirNotice[];            // sorted by statement, then entry, then code
}
type SubjectKey = { type: 'reference' | 'identifier' | 'display'; value: string };

readFhirSource(text: string, file: number, formulary: Formulary): Result<ImportedSource, FhirSourceError>
checkSamePatient(sources: ImportedSource[]): Result<FhirNotice[], FhirSourceError>   // notices: PATIENT_NOT_CONFIRMED
toRawSourceList(src: ImportedSource, meta: { label: string; kind: RawSourceList['kind'] }): RawSourceList
sourceIdFromLabel(label: string): string
```
Errors and notices are data, not text. The UI turns them into messages with the copy deck, so the core holds no copy and a message cannot leak file text (requirement 1.4): the only file-derived strings that reach a message are `value` (a FHIR `resourceType` or `status` code, cut to 40 characters) and numbers.

## Reading one file (`readFhirSource`)
1. Length check before `JSON.parse`; parse in `try`/`catch`.
2. Shape checks in the order of requirement 1.2, each returning its problem.
3. Index the bundle's `Medication` resources by `fullUrl` and by `Medication/<id>`.
4. For each entry (1-based `entry` number): if `resource.resourceType !== 'MedicationStatement'`, add `SKIPPED_RESOURCE` with the type as `value`; else read one raw item (below) with the next `statement` number.
5. No statements: `NO_MEDICATION_STATEMENTS`.
6. `asOf`: `Bundle.timestamp` if it matches the FHIR instant pattern (`YYYY-MM-DDThh:mm:ss(.sss)?(Z|±hh:mm)`), else `'not stated'` and `TIMESTAMP_MISSING`.
7. Missing synthetic tag (requirement 6.2): `NO_SYNTHETIC_TAG`.
8. Subject keys per requirement 3.4; two different keys of one type in one file: `SEVERAL_PATIENTS_IN_FILE`.

Reading a statement follows requirement 2 field by field. Every read is through small guards (`str(v)`, `arr(v)`, `rec(v)`) that return `undefined` for the wrong type, so a malformed field behaves exactly like a missing one and never throws. String values are trimmed and capped at 2,000 characters (the case-file limit). A field that is present but not read adds its notice: `doseAndRate` gives `DOSE_AMOUNT_NOT_READ`; `dosage[0].text` gives `DOSAGE_TEXT_NOT_READ`; more than one dosage gives `SEVERAL_DOSAGES`; `asNeededBoolean` true together with `timing` gives `AS_NEEDED_AND_SCHEDULE`; any other timing gives `TIMING_NOT_READ`.

Status table (requirement 2.7):

| FHIR `status` | raw `status` | notice | after the normaliser |
|---|---|---|---|
| `active` | `active` | none | active |
| `stopped` | `stopped` | none | stopped |
| `on-hold` | `on hold` | none | on-hold |
| `completed`, `intended`, `not-taken`, `unknown`, `entered-in-error`, anything else | the code as written | `STATUS_NOT_COMPARED` with the code | active plus `UNPARSED_STATUS` (formulary-normaliser 5.3) |
| missing | absent | `STATUS_MISSING` | active (the one allowed default) |

A statement marked `entered-in-error` is kept, not dropped: dropping it would be the reader deciding for the person. It shows as a medicine with the flag and the notice, and the person can leave it off with an `exclude` decision.

## Patient check (`checkSamePatient`)
Group the subject keys of all files by type. If any type has more than one distinct value across files, return `DIFFERENT_PATIENTS` with the file numbers involved (sorted). For each pair of files that share no key type, or a file with no keys, add `PATIENT_NOT_CONFIRMED`. Values are compared as exact strings and are never returned.

## Source details
`sourceIdFromLabel`: `label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')`. Duplicate or empty ids reuse the existing `DUPLICATE_SOURCE_ID` copy.

`CaseState.patient` today requires a numeric age and a sex string. The files do not reliably give them and the import must not invent them (a placeholder such as `age: 0` would be an invented value). This spec therefore widens it to `{ label: string; age: number | null; sex: string | null }`; the case-file guard accepts `null` for both, the UI shows "Not stated", and existing case files (number and string) still import unchanged. This is the only change to an existing core type, and it has its own task and test (requirement 3.7).

## Interface
- `StartView`: an "Import FHIR bundles" button beside "Import a case file".
- `FhirImportDialog` (shadcn `Dialog`): file input (`multiple`, `accept=".json,application/fhir+json,application/json"`), one row per file with a label `Input` and a kind `Select`, the synthetic statement and checkbox, Import and Cancel. Import is disabled until 2 to 4 files are chosen, every kind is set and the box is ticked.
- Files are read with `File.text()`. Size checked from `File.size` first.
- `FhirImportReport`: per file, a section with label, kind, as-of date, statement count, then errors (crimson token, icon and word) and notices (quiet list). Buttons "Reconcile these lists" (only when there are no errors) and "Cancel".
- New reducer action `IMPORT_FHIR_SOURCES(rawSources)` builds the `CaseState` described in requirement 4.3 and goes to Reconcile through the same path as a scenario.
- Nothing is written to `localStorage` or IndexedDB.

### Copy deck additions (need the human to add them to `docs/UX_SPEC.md` first)
| Key | Text |
|---|---|
| fhirImport.open | Import FHIR bundles |
| fhirImport.title | Import FHIR bundles |
| fhirImport.synthetic | Use synthetic data only. Do not load real patient records. |
| fhirImport.confirm | These files contain synthetic data only |
| fhirImport.fileCount | Choose between 2 and 4 files, one per source list. |
| fhirImport.tooLarge | File {n} is larger than 2 MB. Choose a smaller file. |
| fhirImport.reconcile | Reconcile these lists |
| fhirImport.patientLabel | Imported patient |
| problem.NOT_JSON | File {n} is not a JSON file. |
| problem.NOT_OBJECT | File {n} is not a FHIR bundle. Choose a JSON file that contains one. |
| problem.NOT_BUNDLE | File {n} is not a FHIR bundle. Its resource type is {value}. |
| problem.NO_ENTRY_ARRAY | File {n} has no list of medicines. A FHIR bundle needs an entry list. |
| problem.TOO_MANY_ENTRIES | File {n} has too many entries. Load a smaller file. |
| problem.NO_MEDICATION_STATEMENTS | File {n} has no medication statements. |
| problem.NO_MEDICINE_NAME | File {n}, statement {s}: the medicine has no name MedGit can read. Add a name and import again. |
| problem.SEVERAL_PATIENTS_IN_FILE | File {n} names more than one patient. Load one patient's medicines at a time. |
| problem.DIFFERENT_PATIENTS | Files {list} are for different patients. Choose files for one patient. |
| notice.SKIPPED_RESOURCE | Entry {e} is a {value}, not a medication statement. It was skipped. |
| notice.DOSE_AMOUNT_NOT_READ | Statement {s}: a dose amount is given. MedGit does not read it as a strength. |
| notice.TIMING_NOT_READ | Statement {s}: the timing could not be read. Frequency is shown as unreadable. |
| notice.SEVERAL_DOSAGES | Statement {s}: there is more than one dosage. Frequency is shown as unreadable. |
| notice.AS_NEEDED_AND_SCHEDULE | Statement {s}: both "as needed" and a schedule are given. Frequency is shown as unreadable. |
| notice.DOSAGE_TEXT_NOT_READ | Statement {s}: dosage text is not read. |
| notice.STATUS_NOT_COMPARED | Statement {s}: status "{value}" is not one MedGit compares. It is shown as active and flagged. |
| notice.STATUS_MISSING | Statement {s}: no status is given. It is shown as active. |
| notice.TIMESTAMP_MISSING | File {n} has no date. The list date is shown as not stated. |
| notice.NO_SYNTHETIC_TAG | File {n} is not tagged as synthetic data. |
| notice.PATIENT_NOT_CONFIRMED | MedGit could not confirm that files {list} are for the same patient. |
`TOO_LARGE` has no `problem.` row: the code maps it to `fhirImport.tooLarge`.

## Fixtures (`data/fhir/`, all synthetic and tagged)
- `hospital.json`, `gp.json`, `pharmacy.json`: hand-written bundles for "Sample Patient E" covering: coded and uncoded medicines, a `medicationReference` to a bundle `Medication` and one to a `contained` one, a missing strength, a `doseAndRate`, two dosages, `asNeededBoolean` with timing, statuses `completed` and `entered-in-error`, a missing status, a `Patient` resource to skip, a route given only as a coding, a missing timestamp in one file.
- `expected.json`: written by hand, not from the code: per file the raw items, `asOf`, notices (code, statement, entry, value) and subject keys; then the normalised value strings, form-route summaries, issues, `clean` and `conflicts` after merging the three. Cross-check the normalised part with `python3 docs/reference/reference.py` (after the route-form-compare oracle change) by feeding it the expected raw items.
- `bad/*.json`: one file per problem code, each with the expected problem, file number and statement number in `bad/expected.json`.
- `scripts/validate-data.mjs` checks that every fixture carries the synthetic tag and the notice.

## Correctness properties (fast-check)
Generators in `tests/helpers/genFhir.ts`: `genStatement` builds a `MedicationStatement` from the small merge universe (5 drugs, 3 strengths, `1/day`, `2/day`, `prn`, statuses `active`, `stopped`, `on-hold`, forms and routes from route-form-compare) and then deletes or retypes each optional field with probability 0.3; `genOtherResource` (Patient, Observation); `genBundle` mixes 1 to 8 statements with 0 to 3 other resources; `genBrokenBundle` applies one structural break; `genAnyJson` and `fc.string()` for junk.

- **P-FI1 Totality.** For arbitrary strings, arbitrary JSON text and broken bundles, `readFhirSource` does not throw and returns either a source or `FHIR_SOURCE_INVALID` with a known problem code. Validates: fhir-import 1.1, 1.2, 1.5.
- **P-FI2 No silent drop.** For any generated bundle with k statements and j other resources whose statements all have a name, the result has exactly k items in bundle order and exactly j `SKIPPED_RESOURCE` notices; and if any statement lacks every name source, the result is `NO_MEDICINE_NAME` for the first such statement. Validates: fhir-import 1.3, 2.1, 2.2.
- **P-FI3 No invention.** For any generated bundle with random deletions: raw `strength` is present if and only if a strength extension or a readable single-ingredient strength was present; raw `form` and `route` likewise for their sources; raw `frequency` is present if and only if exactly one dosage with an accepted pattern was present; raw `status` is absent if and only if `status` was absent; and every present raw value equals the text at its source location. Validates: fhir-import 2.3, 2.4, 2.5, 2.6, 2.9.
- **P-FI4 Ambiguity is shown, not settled.** For any statement with two or more dosages, or with `asNeededBoolean` true and a timing, the raw frequency is absent and the matching notice is present; `doseAndRate` never changes the raw strength. Validates: fhir-import 2.5, 2.6.
- **P-FI5 Status table.** For any status value (the eight R4 codes, missing, and junk strings), the raw status and notice follow the table in this design, and the status after normalising is `stopped` or `on-hold` only for the FHIR codes `stopped` and `on-hold`. Validates: fhir-import 2.7, 2.9.
- **P-FI6 Round trip with export.** For any generated commit, normalising the items read from `JSON.stringify(toFhirBundle(commit))` gives the commit's entries on drugKey, strength, frequency, status, form and route, and the only notices are `DOSAGE_TEXT_NOT_READ` (MedGit's export writes `dosage[0].text`). Validates: fhir-import 2.2, 4.4.
- **P-FI7 Patient check.** For any 2 to 4 generated sources with random subject keys, `checkSamePatient` errs if and only if some key type has two distinct values, and the error never contains a key value. Validates: fhir-import 3.4, 3.5.
- **P-FI8 Plain messages.** For every error and notice produced in P-FI1 to P-FI7, the rendered copy-deck message has no `{`, `}`, `[`, `$.`, `undefined`, `null`, `Error`, or newline, is at most 200 characters, and contains no substring of the input longer than 40 characters. Validates: fhir-import 1.4, 5.4.
- **P-FI9 Determinism and id rules.** Reading the same text twice gives deeply equal results; `sourceIdFromLabel` returns only `[a-z0-9-]`, no leading or trailing hyphen, and the same id for labels that differ only in case and punctuation. Validates: fhir-import 3.2, 3.3, 4.5.

### Mutation audit (one per property)
| Property | Scratch mutation |
|---|---|
| P-FI1 | remove the `try`/`catch` around `JSON.parse` |
| P-FI2 | skip statements whose name comes from `medicationReference` |
| P-FI3 | read `doseAndRate[0].doseQuantity` as strength when the extension is missing |
| P-FI4 | use the first of several dosages |
| P-FI5 | map `completed` to `stopped` |
| P-FI6 | drop the route coding fallback |
| P-FI7 | compare only `reference` keys |
| P-FI8 | put the raw `resourceType` in the message without the 40-character cut |
| P-FI9 | keep upper-case letters in `sourceIdFromLabel` |

## Test matrix (every criterion)
| Criterion | Golden test | Property |
|---|---|---|
| 1.1, 1.2 | `tests/golden/fhir-import.test.ts` on `data/fhir/bad/*` | P-FI1 |
| 1.3 | `bad/no-name.json` | P-FI2 |
| 1.4 | message snapshots for every `bad/*` and every fixture notice, compared with fixed strings | P-FI8 |
| 1.5 | | P-FI1 |
| 1.6 | `e2e/fhir-import.spec.ts`: one file, five files, a 3 MB file | |
| 2.1 to 2.8 | fixtures `hospital`, `gp`, `pharmacy` against `expected.json` | P-FI2 to P-FI5 |
| 2.9 | fixture rows with deletions | P-FI3, P-FI5 |
| 3.1, 3.2 | `e2e/fhir-import.spec.ts` (kind required, duplicate labels) | P-FI9 |
| 3.3 | fixture without timestamp | P-FI9 |
| 3.4, 3.5 | `bad/different-patients/*` | P-FI7 |
| 3.6 | e2e: no file subject text appears on any view | |
| 3.7 | `tests/golden/fhir-import-casefile.test.ts` (null age and sex round trip); `tests/golden/casefile.test.ts` unchanged and passing | |
| 4.1, 4.2 | fixtures merged against `expected.json`; `bad/duplicate-drug.json` | |
| 4.3 | `tests/golden/fhir-import-casefile.test.ts` | |
| 4.4 | | P-FI6 |
| 4.5 | | P-FI9 |
| 5.1 to 5.3 | `e2e/fhir-import.spec.ts` report contents and buttons | |
| 5.4 | `tests/ui/copy.test.ts` fixed strings and banned words | P-FI8 |
| 6.1 to 6.3 | e2e: button disabled until ticked; notice on every view; export contains the notice | |
| 6.4, 6.5 | e2e: no request after page load; storage keys unchanged | |
| 7.1 to 7.3 | e2e keyboard-only import; axe on the dialog and report | |

## Error handling
`readFhirSource` and `checkSamePatient` return `Result`; nothing throws. The UI reads each file independently, so one bad file does not hide the results of the others.
