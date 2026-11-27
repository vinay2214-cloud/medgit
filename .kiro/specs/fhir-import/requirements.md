# Requirements: fhir-import

## Introduction
Let a person load two to four FHIR R4 bundles of `MedicationStatement` resources, one per source, and reconcile them. Each bundle is turned into a raw source list (`RawSourceList`) and then goes through the existing normaliser and merge, so every rule that applies to the built-in scenarios applies here too. The reader is tolerant: a missing field stays missing and is shown as missing. It never invents a value, never drops a medication, and never picks between two values a file gives for the same thing. When a file cannot be read, the person is told why in plain words.

This is different from interop-export requirement 4 (`fromFhirBundle`), which reads back only bundles MedGit wrote. That function is not changed.

Read first: `.kiro/steering/clinical-safety.md`, `docs/MERGE_SEMANTICS.md` (sections 2, 2a and 3), `.kiro/specs/formulary-normaliser/requirements.md`, `.kiro/specs/interop-export/design.md` (FHIR export layout), `.kiro/specs/route-form-compare/requirements.md`.

Prerequisite: `route-form-compare` is complete, because route is read into the raw item's `route` field.

Terms: a **file** is one bundle the person selected, numbered from 1 in the order chosen. A **statement** is one `MedicationStatement` resource, numbered from 1 in bundle order within its file. An **error** stops the import. A **notice** is shown in the import report and does not stop the import. A **subject key** is a statement's `subject.reference`, or else `subject.identifier` as `system|value`, or else `subject.display`, together with which of the three it is.

Every criterion is checked by a golden test or a fast-check property; `design.md` names which.

## Requirements

### Requirement 1: File validation and plain errors
**User Story:** As a pharmacist, I want to be told clearly why a file cannot be used, so that I can fix it or choose another.

#### Acceptance Criteria
1. THE core function `readFhirSource` SHALL take the text of one file and its file number and return either an imported source or an error with the code `FHIR_SOURCE_INVALID`, a problem code and a plain message.
2. IF the text is longer than 2,000,000 characters, is not valid JSON, is not a JSON object, has a `resourceType` other than `Bundle`, has no `entry` array, has more than 200 entries, or contains no `MedicationStatement`, THEN THE function SHALL return `FHIR_SOURCE_INVALID` with the problem code for that case.
3. IF a statement has no medicine name that can be read by the order in requirement 2.2, THEN THE function SHALL return `FHIR_SOURCE_INVALID` naming the file number and statement number, and SHALL NOT drop the statement or make up a name.
4. EVERY error and notice message SHALL be built from a copy-deck template filled only with file numbers, statement numbers, entry numbers, FHIR field names and FHIR code values of at most 40 characters, and SHALL NOT contain JSON path syntax, exception text, or any other text taken from the file.
5. THE function SHALL NOT throw for any input string.
6. IF the person selects fewer than 2 or more than 4 files, or a file larger than 2 MB, THEN THE application SHALL show the matching plain error before reading any file.

### Requirement 2: Reading statements without inventing
**User Story:** As a pharmacist, I want each statement turned into a medicine exactly as the file gives it, so that I review what the source said and nothing else.

#### Acceptance Criteria
1. THE function SHALL produce exactly one raw item per statement, in bundle order, and SHALL skip each other resource with a notice naming its entry number and `resourceType`.
2. THE raw `name` SHALL be the first present of: `medicationCodeableConcept.text`; the `display` of the first coding that has one; the formulary `display` for a coding with system `urn:medgit:formulary` whose code is a formulary id; the same three read from the `Medication` that `medicationReference` points to inside the file (by `fullUrl`, by `Medication/<id>`, or by `#<id>` in `contained`); `medicationReference.display`.
3. THE raw `form` SHALL be the `valueString` of the extension `urn:medgit:ext:form`, else the referenced `Medication.form.text`, else the `display` of its first coding with one; otherwise absent.
4. THE raw `route` SHALL be `dosage[0].route.text`, else the `display` of its first coding with one, else that coding's `code`; otherwise absent.
5. THE raw `strength` SHALL be the `valueString` of the extension `urn:medgit:ext:strength`, else, for a referenced `Medication` with exactly one ingredient whose strength has no denominator or a denominator of value 1, the numerator as `<value> <unit>`; otherwise absent. THE function SHALL NOT read `doseAndRate` as strength, and SHALL add a notice when `doseAndRate` is present.
6. THE raw `frequency` SHALL be `prn` when the only dosage has `asNeededBoolean` true and no timing, `<n>/day` when the only dosage has `timing.repeat` with `frequency` n from 1 to 4, `period` 1 and `periodUnit` `d` and no `asNeededBoolean` true; otherwise absent, with a notice whenever a dosage element gives a timing or an as-needed flag that was not read. THE function SHALL NOT read `dosage.text`, SHALL NOT choose between several dosage elements, and SHALL NOT choose between an as-needed flag and a schedule given together.
7. THE raw `status` SHALL be `active`, `stopped` or `on hold` for the FHIR codes `active`, `stopped` and `on-hold`; the FHIR code itself, with a notice, for any other code; and absent, with a notice, when `status` is missing.
8. THE raw `note` SHALL be the `text` of each `note` element joined with a space and a slash, or absent.
9. THE function SHALL NOT fill a missing value from another field, another statement, another file, the formulary or a default; the only default anywhere SHALL be the normaliser's `active` for an absent status.

### Requirement 3: Source details and patient check
**User Story:** As a pharmacist, I want each file to become a named source for one patient, so that I never merge two patients' lists.

#### Acceptance Criteria
1. THE application SHALL require the person to give each file a label (default "File n") and to choose its kind (prescriber, dispenser or patient), and SHALL NOT guess the kind from the file.
2. THE source id SHALL be the label lower-cased with each run of characters other than a to z and 0 to 9 replaced by a hyphen and trimmed of hyphens; IF two files give the same id, or an id is empty, THEN THE application SHALL show the existing duplicate-name error and SHALL NOT import.
3. THE source `asOf` SHALL be `Bundle.timestamp` when it is a valid FHIR instant, and otherwise the text `not stated` with a notice; THE function SHALL NOT read the clock.
4. IF the statements of one file have two different subject keys of the same type, or two files have subject keys of the same type that differ, THEN THE import SHALL stop with an error naming the file numbers and SHALL NOT name the patients.
5. WHEN two files have subject keys only of different types, or a file has none, THE import report SHALL show a notice that the patient could not be confirmed for those files.
6. THE imported case SHALL use the patient label "Imported patient" and SHALL NOT show any name, identifier or reference from the files.
7. THE imported case SHALL store the patient's age and sex as `null` and show them as "Not stated", and `importCaseFile` SHALL accept `null` for both while still accepting existing case files unchanged.

### Requirement 4: Normalisation and merge
**User Story:** As a developer, I want imported lists to follow exactly the same rules as built-in ones, so that no special path weakens the safety rules.

#### Acceptance Criteria
1. THE application SHALL normalise each imported raw source list with `normaliseSourceList` and merge them with `mergeSources` with no base, with no import-specific rule.
2. IF a normalised list is invalid (`DUPLICATE_DRUG`), THEN THE import report SHALL name the file and the statements involved in plain words, and THE application SHALL NOT open the Reconcile view for that import.
3. THE imported case SHALL be a `CaseState` with scenario id null, the imported raw source lists, an empty history and no resolutions, and exporting then importing it as a case file SHALL give an equal state.
4. FOR ALL commits, reading the text of `toFhirBundle(commit)` with `readFhirSource` and normalising the result SHALL give entries with the same drugKey, strength, frequency, status, form and route as the commit's entries.
5. THE output of `readFhirSource` SHALL be the same for the same text and file number.

### Requirement 5: Import report
**User Story:** As a pharmacist, I want to see what was read and what was not before I start, so that nothing is hidden.

#### Acceptance Criteria
1. BEFORE reconciling, THE application SHALL show an import report with, per file, its label, kind, as-of date, number of statements read, every skipped resource and every notice, each with its statement or entry number.
2. THE report SHALL show errors and notices separately, and SHALL keep the results of the files that were read when another file has an error.
3. THE application SHALL start reconciling only when the person presses "Reconcile these lists", and SHALL offer "Cancel" that discards the import.
4. EVERY string in the import dialog and report SHALL come from `src/ui/copy.ts` and match the copy deck in `docs/UX_SPEC.md`, and SHALL NOT contain dosing advice or the words banned in `.kiro/steering/clinical-safety.md`.

### Requirement 6: Synthetic data and privacy
**User Story:** As the product owner, I want imports to keep the synthetic-only rule visible, so that the tool is not mistaken for a clinical system.

#### Acceptance Criteria
1. THE import dialog SHALL state "Use synthetic data only. Do not load real patient records." and SHALL keep the Import button disabled until the person ticks "These files contain synthetic data only".
2. WHEN a bundle does not carry the tag with system `urn:medgit:tags` and code `synthetic`, THE report SHALL show a notice for that file.
3. THE synthetic-data notice SHALL stay visible on every view after an import, and every export of an imported case SHALL carry it.
4. THE application SHALL read files only in the browser and SHALL NOT send any request while importing or after.
5. THE application SHALL NOT keep imported files or their content in browser storage.

### Requirement 7: Interface
**User Story:** As a user, I want to reach the import from the start screen and use it with the keyboard.

#### Acceptance Criteria
1. THE Start view SHALL offer "Import FHIR bundles" next to "Import a case file", and SHALL keep listing the scenarios of review-ui requirement 1.2 as before.
2. THE import dialog SHALL let the person choose 2 to 4 files, set each file's label and kind, tick the synthetic confirmation, and import, using the keyboard only, with visible focus and the dialog's focus trapped until it closes.
3. WHEN the import report has errors, THE application SHALL move focus to the first error and announce the number of errors in the live region.
