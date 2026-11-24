# Tasks: fhir-import

Prerequisite: route-form-compare checkpoint passed. Follow `.kiro/steering/clinical-safety.md`. Do not edit `requirements.md`, `docs/MERGE_SEMANTICS.md` or `data/scenarios/*`; if something is wrong, stop and ask. All fixtures are synthetic and carry the notice and the synthetic tag.
Each task ends with `npm run typecheck && npm run lint && npm run test`. Property tasks also run `npm run test:props:fast`, and `npm run test:props` (100 runs) before ticking.

- [ ] 0. Human gate (stop and ask; do not do this yourself)
  - Ask the human to add the copy-deck rows in design.md to `docs/UX_SPEC.md`.
  - _Requirements: 5.4_

- [ ] 1. Hand-written fixtures
  - Write `data/fhir/hospital.json`, `gp.json`, `pharmacy.json`, `expected.json` and `data/fhir/bad/*` by hand as listed in design.md. Do not generate `expected.json` from code.
  - Cross-check the normalised part of `expected.json` with the oracle. Extend `scripts/validate-data.mjs` for `data/fhir/`; `npm run validate:data` passes.
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 4.1, 4.2_

- [ ] 2. Types and guards
  - Create `src/core/fhirSource.ts` with the types in design.md and the `str`, `arr`, `rec` guards. Export from `src/core/index.ts`.
  - _Requirements: 1.1_

- [ ] 3. File validation
  - Length check, guarded parse, shape checks in the order of requirement 1.2, `NO_MEDICATION_STATEMENTS`.
  - Golden: every `bad/*` file gives its expected problem, file and statement number.
  - _Requirements: 1.1, 1.2, 1.5_

- [ ] 4. Statement reader
  - Name, form, route, strength, frequency, status and note in the order of requirement 2, with every notice; `Medication` index for bundle and contained references; skipped resources.
  - Golden: the three fixtures against `expected.json` (raw items, notices, `asOf`).
  - _Requirements: 1.3, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 3.3_

- [ ] 5. Patient check and source details
  - `checkSamePatient`, `toRawSourceList`, `sourceIdFromLabel`; widen `CaseState.patient` and the case-file guard for `null` age and sex.
  - Golden: `bad/different-patients/*`; `tests/golden/casefile.test.ts` unchanged and passing; `tests/golden/fhir-import-casefile.test.ts`.
  - _Requirements: 3.2, 3.4, 3.5, 3.6, 3.7_

- [ ] 6. Normalise and merge the fixtures
  - Golden: normalise and merge the three fixtures with the existing functions and compare with `expected.json` (value strings, form-route summaries, issues, clean, conflicts); `bad/duplicate-drug.json` makes its list invalid and merge returns `INVALID_SOURCE`.
  - _Requirements: 4.1, 4.2, 4.3_

- [ ] 7. Properties
  - Generators in `tests/helpers/genFhir.ts`; P-FI1 to P-FI9 in `tests/properties/fhir-import.props.test.ts`, each with its `// Validates: fhir-import x.y` comment.
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.9, 3.2, 3.3, 3.4, 3.5, 4.4, 4.5, 5.4_

- [ ] 8. Property audits (one per property; break the code in a scratch edit, watch the property fail and shrink, restore byte for byte, log it in `docs/KIRO_LOG.md` with the tool that ran it)
  - [ ] 8.1 Audit P-FI1: remove the `try`/`catch` around `JSON.parse`.
    - _Requirements: 1.1, 1.2, 1.5_
  - [ ] 8.2 Audit P-FI2: skip statements named through `medicationReference`.
    - _Requirements: 1.3, 2.1, 2.2_
  - [ ] 8.3 Audit P-FI3: read `doseAndRate[0].doseQuantity` as strength.
    - _Requirements: 2.3, 2.4, 2.5, 2.6, 2.9_
  - [ ] 8.4 Audit P-FI4: use the first of several dosages.
    - _Requirements: 2.5, 2.6_
  - [ ] 8.5 Audit P-FI5: map `completed` to `stopped`.
    - _Requirements: 2.7, 2.9_
  - [ ] 8.6 Audit P-FI6: drop the route coding fallback.
    - _Requirements: 2.2, 4.4_
  - [ ] 8.7 Audit P-FI7: compare only `reference` subject keys.
    - _Requirements: 3.4, 3.5_
  - [ ] 8.8 Audit P-FI8: put the raw `resourceType` in a message without the 40-character cut.
    - _Requirements: 1.4, 5.4_
  - [ ] 8.9 Audit P-FI9: keep upper-case letters in `sourceIdFromLabel`.
    - _Requirements: 3.2, 3.3, 4.5_

- [ ] 9. Message rendering
  - Copy-deck templates in `src/ui/copy.ts` and a pure `renderFhirMessage(errorOrNotice)` in `src/ui/format.ts`. Fixed-string tests for every `bad/*` file and every fixture notice; banned-word scan.
  - _Requirements: 1.4, 5.4_

- [ ] 10. Import dialog and report
  - Only after task 0 is done. `FhirImportDialog`, `FhirImportReport`, Start view button, `IMPORT_FHIR_SOURCES` action. No browser storage.
  - `e2e/fhir-import.spec.ts`: file-count and size errors, kind required, duplicate labels, synthetic checkbox, report contents, Reconcile and Cancel, keyboard only, focus to first error and live-region count, no request after load, no file subject text on any view, notice on every view and in the case-file export. axe on dialog and report. Screenshots at three widths in light and dark; review them.
  - _Requirements: 1.6, 3.1, 3.2, 3.6, 5.1, 5.2, 5.3, 6.1, 6.2, 6.3, 6.4, 6.5, 7.1, 7.2, 7.3_

- [ ] 11. Checkpoint
  - `npm run typecheck`, `lint`, `test`, `test:props`, `e2e`, `validate:data`, `python3 docs/reference/reference.py --check`, `node scripts/check-traceability.mjs --strict`.
  - Add a line to the README saying FHIR import reads a small subset and is not a validated FHIR client. Log in `docs/KIRO_LOG.md` which tool ran each task.
