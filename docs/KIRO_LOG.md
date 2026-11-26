# Kiro usage log

Running notes for the hackathon write-up. Short, factual entries. Only record what really happened.

## Provenance
- The specs (`.kiro/specs/*`), steering files, docs, fixtures and scripts in the starter pack were drafted with Claude before the build and then loaded into Kiro.
- Repository created on: 2026-11-19 (first commit date).
- **Two development tools were used, in sequence.**
  - **Kiro** (IDE): project-bootstrap tasks 1 to 9: toolchain, design tokens, theme provider, app shell and shadcn primitives, compliance script, README, data validation script (commits `f293bea` to `64d4ec1`, 19 to 21 Nov 2026).
  - **Claude Code** (Anthropic's CLI agent, not a Kiro product): from 21 Nov 2026 onwards: bootstrap tasks 10 to 12, and all of the formulary-normaliser, merge-engine, history-audit, interop-export and review-ui specs. Claude Code followed the same Kiro specs, steering files and task lists; it did not run inside Kiro, so Kiro hooks and Kiro custom agents did not fire during that work.
- Work done with Claude Code is not Kiro work and is not described as such anywhere in this repository.

## Specs
- The six specs in `.kiro/specs/` (EARS requirements, designs with correctness properties, task lists) were the contract for both tools. No `requirements.md`, golden data or source-of-truth doc was edited.
- Claude Code implemented the core specs from `requirements.md` and `design.md` and ticked each `tasks.md` as its checks passed. Every test cites its requirement (`// Validates: <spec> x.y`); `npm run check:traceability` enforces the ids exist.

## Steering
- `clinical-safety.md` shaped the core: no tie-breakers (merge-engine has a test that three sources against one is still a conflict), no invented values (property P-M2), unmapped drugs kept as `unmapped:<slug>`, escalation enforced in `validateResolution`, not only in the UI.
- `testing-pbt.md` set the generator universe (4 source ids, 5 drugs, 3 strengths, 3 frequencies, 30% omission) and the rule that every property must be shown to fail.

## Hooks
- Kiro hooks (`protect-contract`, `core-checks`, `traceability`, `ui-no-hex`, `task-done-checks`, `kiro-log`) were active for the Kiro-built tasks. They do not run under Claude Code; their checks were run by hand there (`npm run typecheck`, `lint`, `test`, `test:props`, `check:traceability`).

## Custom agents
- `medgit-builder`, `ui-critic`, `safety-reviewer` are defined in `.kiro/agents/`. (Record here only what they actually did inside Kiro.)

## MCP
- (Record only what was used inside Kiro.)

## Property-based testing
- Properties at the end of the core specs: P-N1 to P-N6 (normaliser), P-M1 to P-M9 (merge and resolution), P-H1 to P-H6 (history), P-I1 to P-I3 (case file and FHIR). All pass at 100 runs (`npm run test:props`). Written and run with Claude Code as ordinary Vitest tests.
- Mutation audit (each property must be able to fail). Each mutation was applied in a scratch edit, the matching property failed with a shrunk counterexample, then the file was restored byte for byte:
  - Treat absence as agreement in `mergeSources` → P-M4 failed (counterexample: `gp` lists nothing, `patient` lists amlodipine).
  - Make `applyResolutions` fill open conflicts from the first source → P-M2 failed.
  - Drop the `µg` factor → P-N3 failed (furosemide 20 mg written in µg).
  - Make `verifyChain` skip the id recomputation → P-H3 failed.
  - Make case-file export drop `resolutions` → P-I1 failed.
- No property found a bug in the shipped code; the golden tests and the Python oracle (`docs/reference/reference.py --check`) agreed with the implementation on first run.

## Bugs found and fixed during the Claude Code phase
- **Type scale never applied (from bootstrap task 4).** `index.css` declared `--font-size-*` in `@theme`, but Tailwind v4 reads `--text-*`, so `text-title`, `text-display`, `text-small` and the rest generated no CSS; every heading rendered at body size. Found by looking at the first Reconcile screenshot. Fixed by adding `--text-*` keys; regression test in `e2e/smoke.spec.ts` asserts the `h1` font sizes.
- **Header nav unclickable at 768 px.** The control cluster overlapped the nav (`min-w-0` let the left side shrink under it). Found by the new no-horizontal-scroll e2e; fixed in `AppShell.tsx`; the e2e now clicks the nav at seven widths.
- **Horizontal scroll at 360 and 390 px** (header nav, filter group, chart minimum widths) and a **nested button** inside narrow-screen cards. Found by measuring `scrollWidth` at seven widths; fixed; covered by `e2e/review.spec.ts`.
- **Copy buttons under 40 px.** Found by a touch-target e2e (review-ui 14.6); enlarged.
- Kiro-era `e2e/app-shell.spec.ts` asserted that the mark is an `h1` and that the first Tab lands on the skip link; review-ui 14.8 and 1.5 changed both. The tests were updated to the new contract (one `h1` per view; the skip link is still the first tab stop from the top of the document).

## Release (21 Nov 2026, Claude Code)
- Public repository created at https://github.com/vinay2214-cloud/medgit and the existing history pushed unchanged (no force-push). Before publishing: gitleaks over all commits found no leaks; no `.env`, key or database files were ever committed; dependency licences are permissive or MPL-2.0 (build tooling only).
- GitHub Pages enabled with the Actions source. CI (check and e2e jobs) and the Pages deploy passed on GitHub; CI ran 25 Vitest files and 100 Playwright tests on Linux.
- Live site https://vinay2214-cloud.github.io/medgit/ verified with the e2e suites pointed at it (`PLAYWRIGHT_BASE_URL`): hero flow with golden diff and blame, axe in both themes, case-file and FHIR downloads, responsive widths. Only one origin contacted.
- **Bug found on the live site:** a missing favicon made every page load log a 404 console error. Added `public/favicon.svg` and a no-console-errors e2e test.
- Bundle: one 508 kB script (153 kB gzipped). Lazy-loading the views was measured: about 10 kB gzipped less on first load, but opening a scenario went from about 100 ms to 390-840 ms locally. Rejected and documented.
- The official Devpost rules page refused automated fetching (HTTP 403), so Kiro-usage eligibility was not checked by the agent; the owner must read the rules.

## Build session, 25 Nov 2026 (Kiro IDE)
### Preliminary step (not a spec task): copy-deck strings and a stricter copy-deck test
- Starting state: `npm test` had 1 failure of 351 tests. The copy-deck test (review-ui 16.2) found 63 rows in `docs/UX_SPEC.md` sections 8.1 to 8.3 (added by the human at the task 0 gates of route-form-compare, fhir-import and offline-pwa) that `src/ui/copy.ts` did not have.
- The human chose to add every new deck row to `copy.ts` before route-form-compare task 1. 66 strings were added word for word: the 63 rows plus `form.oral-solution`, `form.oral-suspension` and `form.eye-drops`, which the old test's key pattern (no hyphen) never matched. Each placeholder is a function parameter in deck order. No deck text was changed.
- The copy-deck test was made stricter, with the human's agreement. It reads each row's placeholders, passes one sample per placeholder, fills every placeholder, accepts hyphens in keys, and fails on a parameter-count mismatch or on a plain string where the deck has placeholders. A scratch comparison (deleted afterwards) showed that the 66 original-table rows give the same calls and results as the old test: 46 strings, 7 functions, 13 `err.*` rows, 0 differences. The new test checks 132 rows.
- Drift checks, each restored byte for byte (checked with `cmp`) and green again: one letter changed in `form.oral-solution` failed the test; `.` changed to `!` in `problem.NOT_BUNDLE` failed it; removing the `value` parameter from `notice.STATUS_NOT_COMPARED` failed it with "arity 1, deck has 2".
- Checks: typecheck, lint, test (351 of 351), test:props (27 of 27), `reference.py --check` (clean, hero and messy ok, output unchanged), check-hex, check-traceability, e2e (101 of 101).
- e2e first failed 101 of 101 at browser launch because Playwright's Chromium was not installed. The human approved `npx playwright install chromium`, the only network call of the session. With the `html` reporter a failing run waits on a report server, so e2e now runs with `npm run e2e -- --reporter=line`.
- Hooks: `protect-contract` blocked three read-only shell commands. It treats `>` as a write: twice in `2>/dev/null`, with a protected path named in the command, and once in a `=>` inside a `node -e` script that read `docs/UX_SPEC.md`. Nothing protected was edited. For `core-checks`, `traceability` and `ui-no-hex` (post-save), no output was observed, so not confirmed.
- Safety reviewer: not run. This step changed no `src/core` file.

### route-form-compare task 1: oracle, fixture and data validation (requirements 3.8, 3.9)
- `reference.py --check` before the change: `ok clean 5/0`, `ok hero 3/6`, `ok messy 1/7` (clean/conflicts). After: the same three lines unchanged, plus `ok route-form clean 3 conflicts 5` and `ok self-test 4 cases`.
- Oracle extended per `docs/reference/ORACLE_PLAN.md` steps 1 to 8, from `docs/MERGE_SEMANTICS.md` sections 2a, 3 and 8a only. No TypeScript form or route code was opened (none exists yet). Vocabularies are typed by hand as literal Python sets.
- Fixture: the agent wrote `data/scenarios/route-form.json` by hand from section 8a as a draft at `docs/reference/proposed/route-form.json`, because `data/` is protected. The human copied it into `data/scenarios/` (`cmp` identical), and the draft was then removed. A cross-check against the oracle's `build()` agreed on all six expected keys before the copy. Values not fixed by 8a or design.md, chosen by the agent: title, blurb, patient age 58 and sex F, `asOf` dates, and the GP salbutamol named "Ventolin" ("Salbutamol" with form "MDI" would not map).
- `scripts/validate-data.mjs`: kinds FORM and ROUTE, plus a check on the optional `expected.formRoute` block (same sources and drugKeys as `normalised`, values `<form>|<route>` from the vocabulary or `null`). Negative checks ran on a scratch copy in `/tmp/vd-negative`, edited with the file tools only. Each bad edit was rejected: a form outside the vocabulary, a `formRoute` drugKey missing from `normalised`, a `formRoute` source missing from `normalised`. Each was restored (`cmp`), and the scratch directory was deleted.
- macOS created an AppleDouble file `data/scenarios/._route-form.json` when the human copied the fixture onto this non-HFS volume. `--check` crashed (`UnicodeDecodeError`) and `validate:data` failed on it. With the human's agreement, both tools now skip `._*` names, as `playwright.config.ts` already does. On a `/tmp` copy, both passed with and without a `._` file; the committed versions failed with it. The human said they would delete the file. It was still present at commit time; it is git-ignored (`._*`) and is no longer read by either tool.
- Oracle mutation audit (scratch edit, restored byte for byte with `cmp` after each):
  - (a) "Treat an absent form as equal to any form": **survived**. `--check` still passed. The fixture has no medicine whose only form disagreement is stated against not stated (amoxicillin is tablet/capsule/absent, paracetamol is syrup/tablet). This is a coverage gap found by the audit. It was fixed in the oracle, not the fixture: `--check` now runs a built-in self-test of 4 cases written by hand from sections 2a and 3 (form stated vs not stated conflicts, form absent in both agrees, the same two for route). Rerun with the self-test, mutation (a) failed: `MISMATCH self-test 'form stated vs not stated'`, exit 1. The fixture and section 8a are unchanged.
  - (b) "Fill an absent form from the formulary": failed. `MISMATCH route-form conflicts`, `MISMATCH route-form formRoute` and the self-test mismatch, exit 1.
- Checks: typecheck, lint, test (351 of 351), test:props (27 of 27), `--check` (all ok), validate:data, check-traceability, check-compliance, e2e (101 of 101).
- Hooks: `protect-contract` blocked two shell commands. The first was a negative check that edited a scratch copy whose path was relative to `/tmp/medgit-vd` (`data/scenarios/route-form.json`). The second combined `cmp` on a relative scratch path with `rm`. Neither touched the repo. The agent stopped both times; the human set the method (file tools in `/tmp`, absolute paths, deletion in a separate command). For `core-checks`, `traceability` and `ui-no-hex`, no output was observed, so not confirmed.
- Safety reviewer: not run. Task 1 changed no `src/core` file.

### route-form-compare task 2: legacy case-file fixture (requirement 5.4)
- `tests/fixtures/casefile-legacy-hero.json` was generated from commit `5be5639c3ad807c437dd4001b77afbc47f485a91`, with a clean working tree and no change to `src/`. It is never to be regenerated.
- Method: a one-off Vitest file (deleted after one run) used the existing test helper `heroAfterCommit()`. That helper runs the hero `demoScript` through `validateResolution`, applies `demoCommit` with a fixed clock, and passes the result to `exportCaseFile` with the hero scenario's patient, notice and raw sources, no working resolutions, and `exportedAt` fixed at `2026-11-20T10:00:00Z`. It was not exported through the browser.
- The file has 3 commits (`1602990`, `362a0ac`, head `7d996ca`), schema `medgit.case/1` and the synthetic notice. No commit entry and no raw item has a `form` or `route` key. In the same run, `importCaseFile` accepted it and `verifyChain` passed. SHA-256 of the file: `034e2b6b8480fde455f91fd5fef56df37c12730fee15ddea40d48e78e5cb6612`.
- Checks: typecheck, lint, test (351 of 351), test:props (27 of 27), `--check` (all ok), validate:data, check-traceability, check-compliance, e2e (101 of 101).
- Hooks: no block. For `core-checks` and `traceability` (post-save, matched by the generator file in `tests/`) and `ui-no-hex`, no output was observed, so not confirmed.
- Safety reviewer: not run. Task 2 changed no `src/core` file.

### route-form-compare task 3: types (requirement 2.3)
- The first attempt added every type in MERGE_SEMANTICS section 2. Typecheck then failed at 10 sites across `src/core` (`merge.ts` `KIND_ORDER`, `markers.ts`, `resolve.ts` ×3), `src/ui` (`DecisionStrip.tsx` ×2, `ReviewChart.tsx`, `copy.ts` ×2) and `tests/golden/merge.test.ts`, because of the wider `ConflictKind`, `IssueCode` and custom `Decision` value. The agent stopped and asked.
- **Widenings deferred by decision (human, option B).** Task 3 adds only the types that compile on their own: `DoseForm`, `Route`, `MedEntry.form?` and `route?` (optional, no `null`), `RawItem.route?`, `NormIssue['field']` and `DiffField`. The `IssueCode` widening moves to task 5; the `ConflictKind` widening (with `KIND_ORDER` FORM 4, ROUTE 5, and the guard-free `fieldOfKind` changes) moves to task 6; the custom `Decision` value widening moves to task 7. Notes were added to tasks 3, 5, 6 and 7 in `tasks.md`; every `_Requirements_` line is unchanged and `check-traceability --strict` passes.
- "The error unions" in task 3 was read as the issue-code union, confirmed by the human. `errors.ts` is unchanged (design.md: no new error codes).
- Only `src/core/types.ts` changed under `src/`; there is no runtime change.
- The legacy fixture `tests/fixtures/casefile-legacy-hero.json` still imports and `verifyChain` passes (commits `1602990`, `362a0ac`, `7d996ca`), checked with a one-off Vitest file that was deleted afterwards.
- Checks: typecheck, lint, test (351 of 351), test:props (27 of 27), `--check` (all ok), validate:data, check-traceability (also `--strict`), check-compliance, e2e (101 of 101).
- **Safety reviewer (custom agent `safety-reviewer`, run in Kiro IDE on the uncommitted diff): PASS on all eight invariants** (1 a person decides, 2 no silent drop, 3 no invention, 4 escalation in core, 5 base only labels, 6 deterministic, 7 language, 8 tests). It confirmed that the `DoseForm` and `Route` literals match section 2 word for word and that the deferred widenings are absent. Risks it raised, all left open for later tasks or the human: (1, medium, later tasks) `casefile.ts` `entryOut` and `medEntry`, and `fhir.ts`, rebuild entries field by field and would drop form and route once they are set (planned in tasks 9 and 10); (2, low) `exactOptionalPropertyTypes` is off, so `form: undefined` would compile; (3, low) `design.md` "Types" still lists the deferred widenings as part of task 3; (4) task 3 not yet ticked (now ticked).
- Hooks: no block. For `core-checks` (post-save on `src/core/types.ts` and the scratch test) and `traceability` (post-save on `tasks.md` and the scratch test), no output was observed, so not confirmed.

### route-form-compare task 4: form and route readers (requirements 1.2, 1.3, 1.4, 1.8, 1.9, 2.2)
- After task 3, with the human's agreement, one line was added under "Types" in `design.md`: the `IssueCode`, `ConflictKind` and custom `Decision` widenings land in tasks 5, 6 and 7. Nothing else in `design.md` changed.
- New: `src/core/normalise/form.ts` (`FORM_TEXTS`, `parseForm`, `formatForm`) and `route.ts` (`ROUTE_TEXTS`, `parseRoute`, `formatRoute`), typed from section 2a. The load-time duplicate check is a shared `vocabularyIndex` in `src/core/text.ts`; it throws on a text listed twice, a blank text, or a text not in `norm()` form. All of these are re-exported from `src/core/index.ts`. The readers are not wired into `normaliseItem` yet (task 5).
- Tests: `tests/core/form.test.ts` and `tests/core/route.test.ts`, 157 cases. Each file has its own literal copy of the section 2a table and checks the exported table equals it. They cover every accepted text, case and separator variants, absent and blank, unreadable, very long (200,000 characters) and non-Latin input, the formatters and the duplicate check. One assertion in the first draft was wrong: "oralé" reads as oral, because `é` acts as a separator. The test was corrected to the contract, and the oracle gives the same result.
- The legacy fixture still imports and `verifyChain` passes (one-off Vitest file, deleted). The first run's output was lost while e2e ran at the same time; it was rerun alone.
- Checks: typecheck, lint, test (508 of 508), test:props (27 of 27), `--check` (all ok), validate:data, check-traceability `--strict`, check-compliance, e2e (101 of 101).
- **Safety reviewer (custom agent, Kiro IDE, uncommitted diff): PASS on all eight invariants.** It checked `FORM_TEXTS` (11 words, 27 texts) and `ROUTE_TEXTS` (10 words, 26 texts) against section 2a with its own script. Risks it raised:
  - (1, medium) **Contract gap:** a form or route written only in non-Latin script (e.g. "таблетка", Cyrillic "РО") is blank after `norm()`, so it gets no value and no issue; non-Latin or accented letters act as separators ("не tablet" reads as tablet). `parseStatus` flags the same kind of text as `UNPARSED_STATUS`. This matches section 2a and requirement 1.3 as written; a fix needs the human to amend the contract. Raised with the human; no code change.
  - (2, low to medium) a non-string raw `form` would become "not stated" once wired. The agent noted the case-file import already rejects it (`casefile.ts` `rawItem` uses `optText`); `route` is added there in task 9.
  - (3, low) requirement 1.8 is checked by fixed variants until P-RF1 and P-RF2 in task 10.
  - (4, low) `vocabularyIndex` is public. The agent kept it public because it is pure and stateless, and tests import only from `@core`; raised with the human.
  - (5) tick the task (done).
- Hooks: no block. For `core-checks`, `traceability` (post-save on the new tests and the scratch file) and `ui-no-hex`, no output was observed, so not confirmed.

### Contract amendment: unreadable non-Latin form and route text; kindConflict copy
- Why: the safety-reviewer found in task 4 that a form or route written in non-Latin script was read as blank (no value, no issue), and that non-Latin or accented letters were read around ("не tablet" read as tablet).
- How: the human wrote four blocks (file, place, old text, new text) in `docs/reference/proposed/amendments.md` and turned on the protected-file override for one session. The Kiro agent applied them word for word. Each old text occurred exactly once. A script applied the blocks to the files at `24286c9` and the results were byte-identical to the edited files.
- `.kiro/specs/route-form-compare/requirements.md`: "Foreign character" added to the terms line; requirement 1, criteria 2, 3 and 4 replaced as one block; criterion 8 replaced.
- `docs/MERGE_SEMANTICS.md` section 2a: the "How they are read" paragraph and the outcome table replaced (first row that fits decides; a foreign character gives `UNPARSED_FORM` / `UNPARSED_ROUTE`). The `FORM_NOT_IN_FORMULARY` row is unchanged.
- `docs/UX_SPEC.md`: `kindConflict.OMISSION`, `DOSE`, `FREQUENCY` and `STATUS` added to section 8 after `kind.STATUS`; `kindConflict.FORM` and `kindConflict.ROUTE` added to section 8.1 after `kind.ROUTE`.
- `src/ui/copy.ts`: `FORM: 'Form conflict'` and `ROUTE: 'Route conflict'` added to `copy.kindConflict`, typed `Record<ConflictKind | 'FORM' | 'ROUTE', string>` like `copy.kind`. The copy-deck test (review-ui 16.2) parses all six `kindConflict.*` rows. A scratch edit of one character (`Route conflicx`) made it fail with `kindConflict.ROUTE: "Route conflict" -> "Route conflicx"`; it passed again after the edit was reverted.
- No reader code changed. `parseForm` and `parseRoute` do not follow the amended 1.2 to 1.4 yet; that fix is separate work.
- `docs/reference/proposed/amendments.md` deleted.
- Checks: typecheck, lint, test (508 of 508), test:props (27 of 27), `--check` (all ok), validate:data, check-traceability `--strict`, check-compliance, e2e (101 of 101).
- Hooks: no block and no hook output observed for any edit in this session, including the edits to protected files under the override.

### route-form-compare: unreadable non-Latin form and route text (requirements 1.2, 1.3, 1.4, 1.8, 1.9)
- Gap: in task 4 the safety-reviewer found that form or route text in non-Latin script ("таблетка", Cyrillic "РО") was read as blank (no value, no issue), and that non-Latin or accented letters were read around ("не tablet" read as tablet). The contract amendment in `1b9f693` closed it in the contract; this entry is the code.
- Fix: `hasForeignChar` in `src/core/text.ts`, `/(?![A-Za-z0-9])[\p{L}\p{M}\p{N}]/u` on the raw text. `parseForm` and `parseRoute` return `UNPARSED_FORM` / `UNPARSED_ROUTE` when it matches, before `norm()` (unchanged). Exported from `src/core/index.ts` for the unit test.
- Tests: the old non-Latin tests were replaced by the human's lists, and the new expectations were run against the old readers: 13 failed. A non-ASCII separator variant (emoji, em dash, middle dot) was added for amended 1.8. Unit tests went from 508 to 526.
- Oracle: `_parse_word` has the same check via `unicodedata.category`. Its self-test went from 4 to 17 cases (reader cases plus gp "не tablet" against hospital "tablet" giving a FORM conflict). A scratch copy without the check gave 6 mismatches and exit 1 at 14 cases; the new rule gives all ok. Scenario lines of `--check` are byte-identical to before.
- Lone surrogate: category Cs is not L, M or N, so by contract it is a separator: `'\uD800tab\u0000'` reads as tablet. Tests and oracle now assert this.
- Unicode versions: the oracle's Python 3.9.6 has Unicode 13.0 and Node 24.21 has 17.0, so they can differ on very recent characters. All four scenarios and `tests/fixtures/casefile-legacy-hero.json` are entirely ASCII, so `--check` is unaffected. A throwaway Vitest file (deleted afterwards) confirmed this and that the legacy fixture imports (3 commits) and `verifyChain` passes.
- Hook block: protect-contract blocked a read-only shell scan because the command named `data/scenarios/*.json` and contained `2>&1`; its shell-write pattern treats any `>` as a write. Stopped and asked; the human chose a redirect-free re-run, done with the throwaway Vitest file. No other block.
- Safety reviewer (custom agent): PASS on all eight invariants. Fixed from its risks: assert lone-surrogate results, a `hasForeignChar` test for KELVIN SIGN and U+0130 (raw text before case change), oracle cases for a combining mark, ASCII separators and a lone surrogate. Left for the human: (1, medium) unassigned code points (Cn) and new letters count as separators in an older runtime, so results can differ by Unicode version; counting Cn as foreign would need a contract change. (2, low-medium) the P-RF2 text in design.md does not yet name the foreign-character outcome; due when task 10 writes the property.
- Checks: typecheck, lint, test (526 of 526), test:props (27 of 27), `--check` (all ok), validate:data, check-traceability `--strict`, check-compliance, e2e (101 of 101).
- Post-save hooks (`core-checks`, `traceability`): no output observed for any save, so not confirmed that they ran.

### route-form-compare: P-RF2 blank test must be independent (docs only, `6c7b358`)
- `design.md` P-RF2 now names the foreign-character outcome, defines blank as "no letter, mark or number of any script", and requires the property to decide blank-ness and foreign characters with its own predicates, not `norm() === ''` or `hasForeignChar`. Raised by the safety-reviewer in the previous session.

### route-form-compare task 5: normaliser integration (requirements 1.1, 1.5, 1.6, 1.7, 2.1, 2.2, 3.9)
- Code: `normaliseItem` reads form via `parseForm(raw.form)` and route via `parseRoute(raw.route)`. `mapDrug` still gets the raw form text and never the route. `FORM_NOT_IN_FORMULARY` / `ROUTE_NOT_IN_FORMULARY` fire when the drug is mapped and the word read differs. Not stated is an absent key (conditional spreads). Also added: `formatFormRoute`, form and route in `renderRaw`, and a `loadFormulary` check that the item's form and route are vocabulary words.
- `IssueCode` widened with the four codes (deferred from task 3). `ISSUE_CODES` is now built from a `Record<IssueCode, true>`, so a missing code fails to compile.
- Copy: `copy.problems` has four entries returning the existing `issue.*` deck strings unchanged; no new text. Lines for these codes do not name the medicine because the deck strings have no placeholder.
- Tests: `tests/golden/route-form.test.ts` (fixture `normalised`, `formRoute`, `issues`, issue records, absent keys), `tests/core/normalise-form-route.test.ts`, `tests/ui/problems-form-route.test.tsx`, and two tests in `tests/golden/casefile.test.ts`. Unit tests went from 526 to 540. `tests/golden/normalise.test.ts` is unchanged and passes.
- Scratch mutations (Kiro agent, shell, reverted byte for byte): filling an absent form from `item.form` gave 5 failures; giving `raw.route` to `mapDrug` gave 1 failure (Metformin with route "salbutamol inhaler" became `salbutamol-inhaler`, "500000 mcg").
- Fixtures: `--check` scenario lines unchanged. A throwaway Vitest file (deleted) confirmed that the legacy hero fixture imports (3 commits), `verifyChain` passes and no commit has a `form` or `route` key. messy's patient "Salbutamol" with form "tab" is unmapped, so it now carries form `tablet` with no flag; no golden value changes.
- Safety reviewer, first run: FAIL. `casefile.ts` `FLAGS` listed only the five old flags, so a committed entry with a new flag gave `CASEFILE_INVALID` on re-import. Fixed by deriving `FLAGS` from `ISSUE_CODES` minus `DUPLICATE_DRUG`. The new round-trip test fails with the old list ("history[0].entries[0].flags[0] is not valid") and passes with the fix. Also from its risks: hand-typed `normaliseItem` mapping cases (Salbutamol with inhaler, MDI, metered dose inhaler, "не inhaler"; cross-checked with `reference.py --item`), and a guard that no scenario prior commit states form or route.
- Safety reviewer, second run: previous FAIL resolved; all invariants PASS; no circular import; `FLAGS` still rejects `DUPLICATE_DRUG` and unknown codes.
- Known gaps carried to later tasks:
  - The case file does not carry raw `route`, entry `form`/`route`, FORM/ROUTE conflict ids or custom form/route values until task 9. The flagged-commit test is a tripwire for task 6: when the merge keeps form and route, it fails until `entryOut` and `medEntry` carry them.
  - A committed entry can carry `FORM_NOT_IN_FORMULARY` without a `form` until task 6, because `cloneEntry` does not copy form or route yet.
  - "Salbutamol" with form "MDI" is `unmapped:salbutamol` while "Salbutamol" with "inhaler" is `salbutamol-inhaler` (existing mapping behaviour, unchanged). The same medicine can show as two OMISSION conflicts, which over-reports rather than hides.
  - `renderRaw` is not stable for unmapped entries whose form text completes an alias (documented as "for mapped drugs").
- Known limit, accepted (from the previous review): results for characters newer than the runtime's Unicode version depend on the runtime (oracle Python 13.0, Node 17.0). Accepted because the fixtures are all ASCII.
- Checks: typecheck, lint, test (540 of 540), test:props (27 of 27), `--check` (all ok), validate:data, check-traceability `--strict`, check-compliance, e2e (101 of 101).
- Hooks: no block in this session. Post-save hooks (`core-checks`, `traceability`): no output observed, so not confirmed that they ran.

### route-form-compare step 6a: case file carries form and route (requirements 2.3, 2.4, 5.3, 5.4, case-file part)
- Why: human decision to bring the case-file part of task 9 forward, so that the merge keeping form and route in task 6 cannot break the case-file round trip.
- Code (`src/core/casefile.ts`): `entryOut` writes entry `form` and `route` only when stated; `rawItemOut` writes raw `route` when present. On import, `medEntry` accepts an entry `form` or `route` only as a vocabulary word; `null`, `""`, synonyms, other case, padding and words from the other vocabulary are `CASEFILE_INVALID`, never read as not stated. `rawItem` keeps raw `route` as written (string, at most 2,000 characters); a non-string is `CASEFILE_INVALID`. Absent stays an absent key both ways.
- Tests (`tests/golden/casefile.test.ts`): the round-trip tripwire now uses two replayed prior commits with form and route (stated and absent) plus a head commit with all four new flags. It checks deep equality, identical commit ids, `verifyChain`, byte-identical re-export, and no `null` or `""` form or route in the file. Also new: the vocabulary rejection table, raw-route import, and the legacy fixture (pinned to its three recorded ids, byte-identical re-export with its own `exportedAt`). The old "guard until task 9" test was removed because the gap it guarded is closed. With the old `casefile.ts`, 3 of the 7 case-file tests fail.
- `tasks.md`: notes under tasks 6, 7 and 9; every `_Requirements_` line unchanged.
- Safety reviewer: PASS on all eight invariants. It ran its own mutants of `casefile.ts` in a scratch copy under `/tmp`, outside the repo. Acted on from its risks: notes under task 6 (`CONFLICT_ID`) and task 7 (custom form and route values on import); more rejection cases (case folding, padding, cross-vocabulary words); the legacy fixture pinned to its ids, with byte-identical re-export; fixture path via `import.meta.url`. Left as known: P-RF9 does not exist until task 10.
- Checks: typecheck, lint, test (542 of 542), test:props (27 of 27), `--check` (all ok, lines unchanged), validate:data, check-traceability `--strict`, check-compliance, e2e (101 of 101).
- Hooks: no block. Post-save hooks: no output observed, so not confirmed that they ran.

### How the problems panel names the medicine (fact check for the human, no copy changed)
- In the copy deck, only `UNMAPPED_DRUG` has `{name}` (the raw item name). Strength, frequency and status show `{text}`, the raw field text, not the medicine. These four strings are in a prose line of UX_SPEC section 8, not in a key table, so the copy-deck test does not check them. `STRENGTH_NOT_IN_FORMULARY` ('{text}', the raw strength) and `DUPLICATE_DRUG` ('{text}', filled with the item name) exist only in `copy.ts`.
- `IssuesPanel` puts each source label in a heading and passes `name` for `UNMAPPED_DRUG` and `DUPLICATE_DRUG`, `text` for the rest. So today no line names both the medicine and the unreadable text; the four new lines name neither.

### route-form-compare task 6: merge (requirements 3.1 to 3.9)
- Code: `ConflictKind` gains FORM and ROUTE; `KIND_ORDER` FORM 4, ROUTE 5. `FIELD_KINDS` gains `{FORM, form}` and `{ROUTE, route}`, so the merge field loop and `equalValues` (five-field `changeVsBase`) compare form and route. `fieldOfKind` is now a total table. `equalWord` (two absent values equal, absent never equals stated). `formatField` gives the word or `null`. `cloneEntry` copies form and route only when stated. The case-file `CONFLICT_ID` is built from `KIND_ORDER`, so a FORM or ROUTE resolution round-trips.
- Shared effect: `diffCommits`, `blame` and `renderMarkers` use the same tables, so they now include form and route. The reviewer checked this against sections 3 and 7 and requirement 5.7. The goldens for these stay with task 8.
- Interim safety guard until task 7 (a decision, not in design.md): once the kind widened, a `custom` value on a FORM conflict fell through to `isValidStatus`, and `applyResolutions` would have written it into `status`. TypeScript also flagged that the decision strip would offer the status select as a custom form value. So `formRoutePending` in `resolve.ts` accepts only `escalate` on FORM and ROUTE; `isValidCustomValue` is false for them; `applyResolutions` writes `status` only for STATUS. The strip renders no choose or custom option for FORM and ROUTE. A drug with such a conflict stays pending and cannot be signed off. Noted under task 7 in `tasks.md`.
- Tests: `tests/helpers/data.ts` (test-only) now lists route-form, so the existing normalise, merge and case-file goldens run on it: `route-form clean 3 conflicts 5`, the same as the oracle. New `tests/golden/route-form-merge.test.ts`: clean entries, claims, kind order, five-field `changeVsBase`, order and base independence, oracle-mirroring cases with a 2-against-1 majority, and the interim guard. Case file: escalations on `::FORM` and `::ROUTE` round-trip; an unknown kind is rejected. 542 to 561 tests.
- Mutations (Kiro agent, shell, reverted byte for byte): "absent form equal to any form" was first caught by none of the goldens (55 passed); after the oracle-mirroring cases were added it failed 3. "FORM claims in input order" failed 2.
- Safety reviewer: PASS on all eight invariants. Its risk 1 (medium): for a FORM or ROUTE conflict, the strip showed each claim as strength, frequency and status, so the claims looked identical, and chart cells got no form or route mark. This could hide a difference. It is reachable only through an imported case file. Fixed: `fieldValue` shows the copy-deck word or "Not stated", and `fieldOf` uses `fieldOfKind`. New `tests/ui/route-form-strip.test.tsx`: with the old helpers all 4 fail (every claim read "500 mg, 3 / day, active"). No screenshots: the change is text in an existing slot, in a state the three Start scenarios cannot reach; the visual check stays with task 12.
- Left open from the review: (2, medium) no property covers form or route in the merge until task 10; (3, low, older than this change) `applyResolutions` does not re-check pharmacist authorisation for imported events after an escalation; (4) replace, do not loosen, the interim guard test in task 7; (5) history and marker goldens in task 8.
- Checks: typecheck, lint, test (561 of 561), test:props (27 of 27), `--check` (all ok, lines unchanged), validate:data, check-traceability `--strict`, check-compliance, e2e (101 of 101). Legacy fixture test passes (ids pinned).
- Hooks: no block. Post-save hooks: no output observed, so not confirmed that they ran.
### Contract amendment: escalation authorisation on import (interop-export 2.1, 2.2; route-form-compare 5.3)
- Gap: found while preparing task 7. `validateResolution` enforces merge-engine 7.2 (a clinician cannot decide a conflict whose effective decision is `escalate`) for decisions made in the app, but events in an imported case file reach `applyResolutions` without that check. A hand-edited case file holding "clinician escalates, then clinician chooses" imports, shows the conflict as resolved by the clinician, and can be signed off. The human decided such a file is rejected. Interop-export 2.1 as written (any exported text imports back equal) forbade that rejection, and route-form-compare 5.3 repeated the same round-trip rule.
- How: the Kiro agent proposed three blocks (file, place, old text, new text) in `docs/reference/proposed/amendments-2.md`. The human turned on the protected-file override for one session. The Kiro agent applied the blocks word for word under that override. Each old text occurred exactly once. A script applied the blocks to the files at `0752c27` and the results were byte-identical to the edited files.
- `.kiro/specs/interop-export/requirements.md`: requirement 2, criterion 1 limited to states whose resolutions follow merge-engine 7.2; criterion 2 adds a clinician resolution recorded while the effective decision is `escalate` (replayed in `seq` order after the decisions carried from the head commit) as a `CASEFILE_INVALID` case.
- `.kiro/specs/route-form-compare/requirements.md`: requirement 5, criterion 3 limited the same way, with a reference to interop-export 2.1.
- Criterion numbers unchanged, so no `_Requirements_` or `// Validates` line changed. No code, test or design text changed; the fix and task 7 are separate work.
- `docs/reference/proposed/amendments-2.md` deleted.
- Checks: check-traceability `--strict`, check-compliance. Other suites not run (no code changed).
- Hooks: no block and no hook output observed for any edit in this session, including the edits to protected files under the override.

## Decisions taken without changing the contract (flagged for the human)
- review-ui 8.5 says that after a sign-off every medicine shows as "agreed". Under the unanimity merge the sources still disagree, so the app carries the head commit's decisions forward when the head signed off exactly these source versions: rows read "Decided", seams are closed, nothing is left to decide, and each source column keeps showing what that source really says. It does not rewrite the sources.
- Chart columns and marker groups use sorted source ids (gp, hospital, patient, pharmacy), as review-ui 4.1 says ("id order"). The UX spec's examples list hospital first.

## Numbers (fill in at the end)
- Specs: 6. Requirements (acceptance criteria): see `node scripts/check-traceability.mjs --report`.
- Tests: see the README test section for current counts.

## Lessons
- (three things you would tell another builder)
