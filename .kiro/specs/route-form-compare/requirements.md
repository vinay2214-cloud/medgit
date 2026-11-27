# Requirements: route-form-compare

## Introduction
Add dosage form and route to what MedGit compares. Today a list that says "Amoxicillin tablet" and a list that says "Amoxicillin capsule" both map to `amoxicillin-cap` and agree, and the difference is lost. After this spec, form and route are read as written, compared like strength, frequency and status, and shown as FORM and ROUTE conflicts when the lists disagree. Nothing is filled in from the formulary.

Read first: `.kiro/steering/clinical-safety.md`, `docs/MERGE_SEMANTICS.md` (sections 2, 2a, 3, 4, 5, 7, 8a and 10; text marked **[route-form-compare]** is this spec's contract), `docs/reference/ORACLE_PLAN.md`, `.kiro/specs/formulary-normaliser/requirements.md`, `.kiro/specs/merge-engine/requirements.md`.

Terms: **vocabulary word** is one of the `DoseForm` or `Route` words in `docs/MERGE_SEMANTICS.md` section 2a. **Accepted text** is a text listed for a word in those tables. **Foreign character** is a character in Unicode general category L (letter), M (mark) or N (number) other than a to z, A to Z and 0 to 9, for example `é`, `Р`, `錠` or `２`. **Not stated** means the entry has no `form` (or no `route`) property. **Form-route summary** is `"<form>|<route>"` with `null` for not stated. **Legacy entry** is an entry that states neither form nor route.

Every criterion is checked by a golden test or a fast-check property; `design.md` names which.

Cross-spec note: `submission-polish` 1.1 says the limits note states that route and dosage form are not compared. Requirement 6.5 here replaces that text when this spec ships. The human must amend `submission-polish` 1.1 before task 12 runs; until then, stop at task 12 and ask.

## Requirements

### Requirement 1: Reading form and route
**User Story:** As a pharmacist, I want the dosage form and route read exactly as each list writes them, so that a difference between lists is not lost and nothing is filled in for me.

#### Acceptance Criteria
1. THE normaliser SHALL read an entry's form only from the raw item's `form` field and its route only from the raw item's `route` field, and SHALL NOT read them from the name, from the formulary, from another source or from a default.
2. WHEN the raw `form` (or `route`) field contains no foreign character and its normalised text exactly equals an accepted text, THE entry SHALL have that accepted text's vocabulary word as its `form` (or `route`).
3. IF the raw `form` (or `route`) field is absent, or contains no letter, mark or number of any script (only whitespace, punctuation and symbols), THEN THE entry SHALL have no `form` (or `route`) property and SHALL get no issue for that field.
4. IF the raw `form` (or `route`) field contains a foreign character, or is present, not blank and matches no accepted text, THEN THE entry SHALL have no `form` (or `route`) property and SHALL carry the issue `UNPARSED_FORM` (or `UNPARSED_ROUTE`), recorded with the item index, the field name and the raw text.
5. WHEN the drug is mapped and a form (or route) was read and it differs from the formulary item's `form` (or `route`), THE entry SHALL keep the value read and SHALL carry the issue `FORM_NOT_IN_FORMULARY` (or `ROUTE_NOT_IN_FORMULARY`).
6. THE issues `UNPARSED_FORM`, `UNPARSED_ROUTE`, `FORM_NOT_IN_FORMULARY` and `ROUTE_NOT_IN_FORMULARY` SHALL be non-blocking: they SHALL appear in the entry's `flags` and SHALL NOT make a source list invalid.
7. THE raw `route` field SHALL NOT change the drugKey, strength, frequency or status of an entry.
8. FOR ALL vocabulary words and FOR ALL accepted texts, reading the text with any change of letter case and any run of separators (characters that are not letters, marks or numbers) between and around its tokens SHALL give the vocabulary word of that accepted text.
9. THE readers SHALL NOT throw for any string, including empty, very long and non-Latin strings.

### Requirement 2: Value strings and storage
**User Story:** As a developer, I want the new fields added without changing any existing value, commit id or saved file, so that the golden data and users' saved work stay valid.

#### Acceptance Criteria
1. THE entry summary `<strength>|<frequency>|<status>` SHALL be unchanged, and WHEN given the sources of `hero.json`, `clean.json` and `messy.json`, THE normaliser SHALL still produce exactly their `expected.normalised` value strings and `expected.issues` codes.
2. THE functions `formatForm` and `formatRoute` SHALL return the vocabulary word, or `null` when not stated, and `formatFormRoute` SHALL return the form-route summary.
3. THE core SHALL store a not-stated form or route as an absent property, never as `null`, so that the canonical JSON of a legacy entry contains no `form` key and no `route` key.
4. FOR ALL commits whose entries are all legacy entries, THE commit id SHALL equal the SHA-256 of the canonical JSON of the same commit built with only the fields that existed before this spec.

### Requirement 3: Comparison and conflicts
**User Story:** As a pharmacist, I want a disagreement about form or route shown as its own conflict, so that I decide it like any other.

#### Acceptance Criteria
1. WHEN the sources that list a medicine hold more than one distinct form, counting "not stated" as one of the values, THE engine SHALL create a FORM conflict with id `<drugKey>::FORM` and one claim per listing source.
2. WHEN the sources that list a medicine hold more than one distinct route, counting "not stated" as one of the values, THE engine SHALL create a ROUTE conflict with id `<drugKey>::ROUTE` and one claim per listing source.
3. THE engine SHALL place a medicine in `clean` if and only if every source lists it and all sources hold equal strength, frequency, status, form and route, where two not-stated values are equal and a not-stated value never equals a stated one.
4. THE engine SHALL order conflicts of one medicine by kind in the order OMISSION, DOSE, FREQUENCY, STATUS, FORM, ROUTE.
5. THE engine SHALL NOT prefer a stated value over a not-stated one, a not-stated value over a stated one, the formulary's value, the majority value or any source's value.
6. WHEN a base commit is given, THE engine SHALL compare all five fields to set `changeVsBase`.
7. THE merge result SHALL be the same for any order of the input sources, and its conflicts SHALL be the same with no base, with any base, and for any forms and routes held by the base.
8. WHEN given each of `hero.json`, `clean.json` and `messy.json`, THE merge SHALL still equal the scenario's `expected.clean`, `expected.conflicts` and `expected.removedVsBase`.
9. WHEN given `data/scenarios/route-form.json`, THE normaliser and merge SHALL equal its hand-written `expected.normalised`, `expected.formRoute`, `expected.issues`, `expected.clean`, `expected.conflicts` and `expected.removedVsBase`, which follow `docs/MERGE_SEMANTICS.md` section 8a.

### Requirement 4: Decisions and draft
**User Story:** As a pharmacist, I want to decide a form or route conflict with a reason, so that the reconciled list holds a value a person chose.

#### Acceptance Criteria
1. THE function `validateResolution` SHALL accept `choose`, `custom` and `escalate` on FORM and ROUTE conflicts, and SHALL return `INVALID_DECISION` for `include` or `exclude` on them.
2. IF a `custom` value on a FORM conflict is not a `DoseForm` word, or on a ROUTE conflict is not a `Route` word, THEN THE function SHALL return `INVALID_DECISION`.
3. WHEN a `choose` decision names a claimant whose form (or route) is not stated, THE decided entry SHALL have no `form` (or `route`) property.
4. THE draft SHALL NOT contain an entry whose form or route was neither held by a claimant of that medicine, nor shared by all listing sources, nor typed in a `custom` decision; in particular, a not-stated value SHALL NOT be filled from the formulary.
5. THE escalation and authorisation rules of merge-engine requirement 7 SHALL apply to FORM and ROUTE conflicts unchanged.
6. WHEN the effective decision on a medicine's OMISSION conflict is `exclude`, THE medicine's FORM and ROUTE conflicts SHALL be `superseded`.

### Requirement 5: History, case file, FHIR and markers
**User Story:** As a reviewer, I want form and route changes to show in history and travel in every export, so that the audit trail is complete.

#### Acceptance Criteria
1. THE function `diffCommits` SHALL report a change of form or route as a `changed` item with field `form` or `route` and `from` and `to` as value strings, in the field order strength, frequency, status, form, route.
2. THE function `blame` SHALL treat a change of form or route as a change of the line.
3. THE case file export SHALL include `form` and `route` on commit entries when stated and the raw `route` on raw items when present, and `importCaseFile` SHALL return an equal state for any exported state whose resolutions follow merge-engine requirement 7.2 (interop-export 2.1).
4. THE function `importCaseFile` SHALL accept entries and raw items with or without `form` and `route`, SHALL keep them absent when absent, SHALL return `CASEFILE_INVALID` for an entry `form` or `route` that is not a vocabulary word or a raw `route` that is not a string, and SHALL import the legacy fixture `tests/fixtures/casefile-legacy-hero.json` with a chain that verifies.
5. THE function `toFhirBundle` SHALL export a stated form as an extension with url `urn:medgit:ext:form` and `valueString` the form word, and a stated route as `dosage[0].route` with one coding (system `urn:medgit:route`, code the route word) and `text` the route word, and SHALL omit each when not stated.
6. THE function `fromFhirBundle` SHALL return, for a bundle `toFhirBundle` produced, entries with the same form and route as the commit, absent where absent.
7. THE function `renderMarkers` SHALL render FORM and ROUTE conflicts with the header `<drugKey>  FORM` or `<drugKey>  ROUTE`, grouping claimants by value string, with `null` for not stated.

### Requirement 6: Interface
**User Story:** As a pharmacist, I want to see form and route where they matter and decide them the same way as other conflicts.

#### Acceptance Criteria
1. WHEN a source states a form or route, THE source cell SHALL show it; WHEN a medicine has a FORM or ROUTE conflict, EACH claimant's cell SHALL show the word or "Not stated" for that field, underlined with the source's thread colour.
2. THE row SHALL show a "Form" or "Route" pill for each FORM or ROUTE conflict, and the row's accessible name SHALL include "Form" or "Route" among its kinds.
3. THE decision strip SHALL offer, for a FORM or ROUTE conflict, one choice per claimant with the copy-deck text "Use {source} value: {value}" (key strip.use in src/ui/copy.ts) and a custom value picked from the vocabulary in a select control, never typed as free text.
4. THE Problems panel SHALL list each of the four new issue codes with its copy-deck text.
5. THE limits note SHALL state that MedGit compares strength, frequency, status, dosage form and route as written in each list, and that it does not read form or route out of medicine names.
6. EVERY new user-facing string SHALL come from `src/ui/copy.ts` and SHALL match the copy deck in `docs/UX_SPEC.md`, and SHALL NOT contain dosing advice or the words banned in `.kiro/steering/clinical-safety.md`.
7. THE hero end-to-end flow SHALL pass unchanged, with no Form or Route pill shown for the hero scenario.
