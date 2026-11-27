# Tasks: route-form-compare

Prerequisite: all six earlier specs complete. Follow `.kiro/steering/clinical-safety.md`. Do not edit `requirements.md`, `docs/MERGE_SEMANTICS.md` or `data/scenarios/{hero,clean,messy}.json`; if you think they are wrong, stop and ask. Hero, clean and messy golden tests must pass after every task.
Each task ends with `npm run typecheck && npm run lint && npm run test`. Property tasks also run `npm run test:props:fast`, and `npm run test:props` (100 runs) before ticking.

- [x] 0. Human gates (stop and ask; do not do these yourself)
  - Ask the human to add the copy-deck rows in design.md to `docs/UX_SPEC.md`.
  - Ask the human to amend `submission-polish` requirement 1.1, which conflicts with 6.5 here.
  - _Requirements: 6.5, 6.6_

- [x] 1. Oracle and hand-written fixture
  - Record `python3 docs/reference/reference.py --check` output before the change.
  - Extend `reference.py` exactly as in `docs/reference/ORACLE_PLAN.md`, writing from `docs/MERGE_SEMANTICS.md` only.
  - Write `data/scenarios/route-form.json` by hand from section 8a (do not copy output from the oracle or the app). Extend `scripts/validate-data.mjs` for FORM, ROUTE and `formRoute`; `npm run validate:data` passes.
  - `--check` prints `ok` for all four scenarios; hero, clean and messy output is unchanged. Run the two oracle mutations in the plan and record that both fail.
  - _Requirements: 3.8, 3.9_

- [x] 2. Legacy case-file fixture
  - Before any code change: run the hero demo script, commit, export the case file, and save it as `tests/fixtures/casefile-legacy-hero.json`. Never regenerate it.
  - _Requirements: 5.4_

- [x] 3. Types
  - Add the types from `docs/MERGE_SEMANTICS.md` section 2 to `src/core/types.ts`; widen `NormIssue['field']` and the error unions. No behaviour change yet; all tests pass.
  - Note (human decision, 25 Nov 2026): this task adds only the types that compile on their own: `DoseForm`, `Route`, `MedEntry.form?` and `route?`, `RawItem.route?`, `NormIssue['field']` and `DiffField`. "The error unions" means the issue-code union; `errors.ts` does not change. Three widenings are deferred, each to the task that first produces it, with its golden tests: the `IssueCode` widening moves to task 5; the `ConflictKind` widening (with `KIND_ORDER` FORM 4, ROUTE 5, and the guard-free `fieldOfKind` changes) moves to task 6; the custom `Decision` value widening moves to task 7.
  - _Requirements: 2.3_

- [x] 4. Form and route readers
  - `src/core/normalise/form.ts` and `route.ts` with `FORM_TEXTS`, `ROUTE_TEXTS`, readers and formatters; load-time duplicate check.
  - Table tests for every accepted text, blank, absent, unreadable, very long and non-Latin input.
  - _Requirements: 1.2, 1.3, 1.4, 1.8, 1.9, 2.2_

- [x] 5. Normaliser integration
  - Wire the readers into `normaliseItem` (route not given to `mapDrug`), add the formulary flags, the `loadFormulary` vocabulary check, `formatFormRoute`, and `renderRaw` form and route.
  - Golden: `tests/golden/route-form.test.ts` for `normalised`, `formRoute` and `issues`; confirm `tests/golden/normalise.test.ts` is unchanged and passes.
  - Note (human decision, 25 Nov 2026, moved from task 3): widen `IssueCode` with `UNPARSED_FORM`, `UNPARSED_ROUTE`, `FORM_NOT_IN_FORMULARY` and `ROUTE_NOT_IN_FORMULARY` here, in the task that first produces it, with its golden tests.
  - _Requirements: 1.1, 1.5, 1.6, 1.7, 2.1, 2.2, 3.9_

- [x] 6. Merge
  - Extend `mergeSources` with FORM and ROUTE, the kind order and five-field `changeVsBase`.
  - Golden: fixture `clean`, `conflicts`, `removedVsBase`; `tests/golden/merge.test.ts` unchanged and passing.
  - Note (human decision, 25 Nov 2026, moved from task 3): widen `ConflictKind` with FORM and ROUTE here, with `KIND_ORDER` FORM 4, ROUTE 5, and the guard-free `fieldOfKind` changes, in the task that first produces it, with its golden tests.
  - Note (human decision, 26 Nov 2026): the case-file part of task 9 moved forward to step 6a, done before this task: `exportCaseFile` and `importCaseFile` carry entry `form` and `route` and raw `route`, absent stays absent, and the round-trip tripwire in `tests/golden/casefile.test.ts` must stay green at every commit from now on. When `ConflictKind` gains FORM and ROUTE here, widen the case-file `CONFLICT_ID` check too, with a round-trip golden holding a resolution on a `::FORM` and a `::ROUTE` conflict.
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9_

- [x] 7. Decisions and draft
  - Extend `validateResolution`, `isValidCustomValue` and `applyResolutions` per design.md.
  - Golden: `tests/golden/route-form-decisions.test.ts` with the fixed decision table.
  - Note (human decision, 25 Nov 2026, moved from task 3): widen the custom `Decision` value with `DoseForm` and `Route` here, in the task that first produces it, with its golden tests.
  - Note (step 6a follow-up, 26 Nov 2026): the case-file import of a `custom` string value accepts statuses only; widen it to `DoseForm` and `Route` words in this task, with a round-trip golden holding `custom` on a `::FORM` and a `::ROUTE` conflict.
  - Note (task 6, 26 Nov 2026): task 6 added an interim fail-closed guard (`formRoutePending` in `resolve.ts`: FORM and ROUTE conflicts accept only `escalate`; `isValidCustomValue` is false for them) and its test in `tests/golden/route-form-merge.test.ts`. Delete the guard here and replace that test with the requirement 4.x decision table; do not loosen it in place. The decision strip shows no choose or custom options for FORM and ROUTE until task 12.
  - Note (human decision, 26 Nov 2026, replaces the last sentence above): task 7 also adds the DecisionStrip inputs from design.md for FORM and ROUTE (one choice per claimant, and a custom value from the vocabulary in a shadcn Select with copy-deck labels). Task 12 keeps cells, pills, accessible names, the Problems panel, the limits note and the route-form e2e. The select has no placeholder text because the copy deck has no row for one.
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6_

- [x] 8. History, markers
  - Extend `diffCommits`, the blame value comparison and `renderMarkers`.
  - Golden: `tests/golden/route-form-history.test.ts`; exact-text marker tests for `amoxicillin-cap::FORM` and `salbutamol-inhaler::ROUTE`.
  - _Requirements: 5.1, 5.2, 5.7_

- [x] 9. Case file and FHIR
  - Extend the case-file guards and exporter, `toFhirBundle` and `fromFhirBundle`.
  - Golden: legacy fixture imports and `verifyChain` passes; new FHIR case on the decided fixture; existing FHIR and case-file goldens unchanged.
  - Note (human decision, 26 Nov 2026): the case-file part (guards and exporter for entry `form` and `route` and raw `route`, the legacy fixture golden) moved to step 6a, before task 6. What is left here is FHIR (`toFhirBundle`, `fromFhirBundle`) and a final check that the step 6a case-file tests still pass.
  - _Requirements: 2.4, 5.3, 5.4, 5.5, 5.6_

- [x] 10. Properties
  - Extend the generators as in design.md. Write P-RF1 to P-RF10 in `tests/properties/route-form.props.test.ts`, each with its `// Validates: route-form-compare x.y` comment.
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2.3, 2.4, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 4.3, 4.4, 5.1, 5.2, 5.3, 5.6_

- [x] 11. Property audits (one per property; break the code in a scratch edit, watch the property fail and shrink, restore byte for byte, log it)
  - [x] 11.1 Audit P-RF1: skip `norm()` in the lookup.
    - _Requirements: 1.2, 1.8_
  - [x] 11.2 Audit P-RF2: fill an absent form from the formulary.
    - _Requirements: 1.1, 1.3, 1.4, 1.9_
  - [x] 11.3 Audit P-RF3: compare the form read with the formulary route.
    - _Requirements: 1.5, 1.6_
  - [x] 11.4 Audit P-RF4: pass `raw.route` into `mapDrug`.
    - _Requirements: 1.7_
  - [x] 11.5 Audit P-RF5: treat an absent form as equal to any form.
    - _Requirements: 3.1, 3.2, 3.3, 3.5_
  - [x] 11.6 Audit P-RF6: compare forms against the first input source only.
    - _Requirements: 3.4, 3.6, 3.7_
  - [x] 11.7 Audit P-RF7: fill an open FORM conflict from the first claimant.
    - _Requirements: 4.3, 4.4_
  - [x] 11.8 Audit P-RF8: store not stated as `form: null`.
    - _Requirements: 2.3, 2.4_
  - [x] 11.9 Audit P-RF9: drop `route` in `exportCaseFile`.
    - _Requirements: 5.3, 5.6_
  - [x] 11.10 Audit P-RF10: skip the route comparison in `diffCommits`.
    - _Requirements: 5.1, 5.2_

- [x] 12. Interface
  - Only after task 0 is done. Cells, pills, accessible names, decision-strip select, Problems panel, limits note, all strings from `src/ui/copy.ts`.
  - Tests: `tests/ui/route-form.test.tsx`, `tests/ui/copy.test.ts`, `e2e/route-form.spec.ts` (opens the "Dosage form and route" scenario from the Start view; an additional test imports a case file that a test helper builds from the fixture's raw sources). Screenshots at 1440x900, 1024x768, 390x844 in light and dark; review them; `e2e/hero.spec.ts` unchanged and passing.
  - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7_

- [x] 13. Checkpoint
  - `npm run typecheck`, `lint`, `test`, `test:props`, `e2e`, `validate:data`, `python3 docs/reference/reference.py --check`, `node scripts/check-traceability.mjs --strict`.
  - Remove the "Pending change" note at the top of `docs/MERGE_SEMANTICS.md` only after the human agrees. Log in `docs/KIRO_LOG.md` which tool ran each task.
  - Note (27 Nov 2026): the human removed the note under a one-session override (commit b930451, amendments 3), with the Reconciled list and History List form and route (review-ui task 18). Full run and oracle mutations logged in `docs/KIRO_LOG.md`.
