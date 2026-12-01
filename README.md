# MedGit

**Git merge for medication lists.** MedGit compares the hospital, GP, pharmacy and patient versions of one person's medicine list, shows every disagreement as a conflict, and records the list a person signs off as a hash-chained commit with a log, a diff and a "last changed" view.

> **All data in this project is synthetic. This is a software demonstration and is not for clinical use.** It gives no dosing advice, checks no interactions and is not a medical device.

- Live app: https://vinay2214-cloud.github.io/medgit/#/start
- Demo video: REPLACE-WITH-VIDEO-URL
- Source: https://github.com/vinay2214-cloud/medgit
- Hackathon: Kiroween 2026, Frankenstein category
- How it was built, with Kiro and with Claude Code: [`docs/KIRO_LOG.md`](docs/KIRO_LOG.md)

## The 30-second version
- **What:** a browser app that reconciles medicine lists the way git merges branches. Each source list is a branch, reconciling is a merge, a disagreement is a conflict, and a sign-off is a commit.
- **Who for:** the clinical pharmacist or clinician who reconciles lists when a patient moves between care settings, and anyone who later needs to know who decided what, and why.
- **Why:** the lists disagree, and the comparison is done by hand. MedGit shows every disagreement, makes a person decide each one with a reason, and keeps an audit trail.
- **The Frankenstein part:** several mismatched medication lists are stitched into one reviewed, signed list, using version control tooling that was never meant for medicine. On screen, each unresolved disagreement is a stitched seam that closes when a person decides.

## The problem
When a patient leaves hospital, the hospital, the GP, the pharmacy and the patient often hold different lists. They can disagree about whether a medicine is taken at all, its strength, how often, whether it was stopped, its form and its route. Someone has to compare them, and the result rarely records who decided what.

Medication errors are a known global problem. WHO estimates the cost associated with medication errors at US$42 billion a year ([WHO, Medication Without Harm](https://www.who.int/initiatives/medication-without-harm)), and describes half of all preventable harm in medical care as medication related ([WHO, 16 Sep 2022](https://www.who.int/news/item/16-09-2022-who-calls-for-urgent-action-by-countries-for-achieving-medication-without-harm)). MedGit makes no claim to reduce either; it makes disagreements visible, resolvable and auditable.

## The solution
| Git idea | In MedGit |
|---|---|
| Branch | One source's list, normalised against a 43-item synthetic formulary (brand names map to one drug, `0.05 mg` equals `50 mcg`, `BD` equals twice daily) |
| Merge | **Unanimity rule:** a medicine merges automatically only when every source lists it with the same strength, frequency, status, form and route |
| Conflict | Anything else: not on every list, dose, frequency, status, form or route. No majority vote, no "most recent wins", no source ranking |
| Resolution | A person chooses a source's value, types a value, or includes or leaves off a medicine. Every decision needs a reason code and a role |
| Escalation | A clinician can escalate; only a pharmacist can then decide. Enforced in the core (`validateResolution`), and again when a case file is imported |
| Commit | Sign-off is allowed only when nothing is left to decide. The commit id is the SHA-256 of its canonical JSON, chained to its parent; `verifyChain` reports "Chain verified" or the first broken commit |
| Save and share | JSON case file (`medgit.case/1`) that saves and reloads the whole case; FHIR R4 `MedicationStatement` bundle export (small subset, local code systems) |

No backend, no network calls at runtime, no runtime AI, no analytics, self-hosted fonts. The hash chain makes edits detectable; it is not a digital signature.

## Workflow
1. **Start.** Pick one of four synthetic scenarios: **Hero** (four lists, six conflicts), **Clean** (four lists written differently that normalise to full agreement), **Messy** (brand names, grams against milligrams, missing strengths, a herbal remedy and an unreadable frequency; unknown items are kept and unreadable fields listed, never guessed) and **Dosage form and route** (three lists that differ on form, route and membership).
2. **Review.** The medication chart shows medicines in rows and sources in columns. A dashed red seam runs under each conflict. A marker view shows the same conflicts as git-style text markers.
3. **Decide.** Select a conflict, pick a decision and a reason, apply. The seam closes.
4. **Escalate.** A clinician hands a conflict to a pharmacist. It waits until someone in the pharmacist role decides it.
5. **Sign off.** When the "to decide" counter reaches 0, write a message and sign off. A short commit id appears.
6. **History.** Log, chain check, changes since the previous sign-off, the decisions, and for each line the commit that last changed it and why.
7. **Export.** Download the case file or the FHIR bundle.

```mermaid
flowchart LR
  A["Start: pick a scenario"] --> B["Normalise each list"]
  B --> C{"Do all sources agree?"}
  C -->|yes| D["Agreed line"]
  C -->|no| E["Conflict: seam open"]
  E --> F["Decision with a reason"]
  E --> G["Escalate to pharmacist"]
  G --> F
  F --> D2["Decided line: seam closed"]
  D --> H["Sign off: SHA-256 commit"]
  D2 --> H
  H --> I["History: log, chain check, changes, last changed"]
  I --> J["Export: case file or FHIR R4 bundle"]
```

## Architecture
```mermaid
flowchart TB
  subgraph DATA["data/ (protected, synthetic)"]
    FO["formulary.json, 43 items"]
    SC["scenarios/*.json with hand-written expected results"]
  end
  subgraph CORE["src/core: pure TypeScript, no React, clock, randomness or network"]
    NO["normalise"] --> ME["merge"] --> RE["resolve"] --> HI["history"]
    CA["canonical JSON + SHA-256"] --> HI
    HI --> CF["casefile: medgit.case/1"]
    HI --> FH["fhir: R4 export"]
  end
  subgraph UI["src/ui: React"]
    ST["state: reducer + selectors"] --> VW["views: Start, Reconcile, History"]
  end
  subgraph CHECK["verification"]
    OR["Python oracle: docs/reference/reference.py"]
    TE["Vitest golden, property, unit; Playwright e2e + axe"]
  end
  FO --> NO
  SC --> NO
  ST -->|"public API: src/core/index.ts"| CORE
  OR -.->|"cross-checks"| SC
  TE -.->|"tests"| CORE
  TE -.->|"tests"| UI
```

| Module | What it does |
|---|---|
| `src/core/normalise/` | Reads names, strength, frequency, status, form and route (`strength.ts`, `frequency.ts`, `status.ts`, `form.ts`, `route.ts`, `mapDrug.ts`); unreadable text stays empty with an issue |
| `src/core/formulary.ts`, `text.ts` | Loads and indexes the formulary; text normalisation |
| `src/core/merge.ts`, `markers.ts` | `mergeSources` (unanimity merge into clean entries and conflicts); `renderMarkers` |
| `src/core/resolve.ts` | `validateResolution`, `applyResolutions`, the escalation rule `escalationProblem` and its replay |
| `src/core/history.ts`, `canonical.ts` | `commitDraft`, `verifyChain`, `log`, `diffCommits`, `blame`, `replayPriorCommits`; canonical JSON and SHA-256 (`@noble/hashes`) |
| `src/core/casefile.ts`, `fhir.ts` | `exportCaseFile` / `importCaseFile`; `toFhirBundle` / `fromFhirBundle` |
| `src/core/types.ts`, `errors.ts`, `clock.ts`, `index.ts` | Shared types, `Result` and error codes, injected clock, the one public entry |
| `src/ui/state/` | Reducer, selectors, store, theme |
| `src/ui/views/`, `components/`, `shell/` | Start, Reconcile and History views; chart, decision strip, panels; app shell and live region |

**Enforced in the core:** the unanimity merge; a reason code and a known role on every decision (`REASON_REQUIRED`, `NOT_AUTHORISED`); a decision only from a source that has a claim (`NOT_A_CLAIMANT`); the pharmacist gate on escalated conflicts, in the app and on case-file import; sign-off only when nothing is pending and a message is given (`UNRESOLVED_CONFLICTS`, `MESSAGE_REQUIRED`); deterministic, canonical output. `tests/architecture.test.ts` fails if `src/core` imports React or the UI, or uses `Date.now()`, `new Date()`, `Math.random()`, `fetch`, storage, `console`, `document` or `window`.

**Done in the UI:** layout, copy, themes, keyboard and screen-reader support, and the role switch, which is a demo control and not authentication. The UI imports only from `@core` (the index). Decisions and sign-off go through the reducer, which calls `validateResolution` and `commitDraft`; the Start view calls `importCaseFile` to read an uploaded file. Details: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), merge rules: [`docs/MERGE_SEMANTICS.md`](docs/MERGE_SEMANTICS.md).

## Safety invariants
The `safety-reviewer` custom agent ([`.kiro/agents/safety-reviewer.json`](.kiro/agents/safety-reviewer.json)) checks each change against these eight, as written in its agent file:
1. A person decides every conflict. Nothing resolves without an explicit resolution event.
2. No medicine is silently dropped. Every drugKey from every source ends in `clean` or in a conflict, and leaves a draft only through an `exclude` decision.
3. No value is invented. A draft value comes from a source claim or from a typed `custom` value.
4. Escalation is enforced in the core (a clinician cannot decide an escalated conflict), not only in the interface.
5. The base commit only labels changes; it never changes which conflicts appear.
6. Output is deterministic and canonical: same inputs, same output, same commit id. No clock, random numbers or storage in src/core.
7. Language: no dosing advice, no interaction claims, no efficacy claims, synthetic notice present.
8. Tests: every behaviour has a golden test or a property; properties were not weakened; tests cite requirement ids.

## Technical stack
Installed versions (`npm ls --depth=0`, 30 Nov 2026):

| Area | Packages |
|---|---|
| Language and build | TypeScript 6.0.3, Vite 8.3.8, `@vitejs/plugin-react` 6.3.0 |
| UI | React 19.3.1, Tailwind CSS 4.3.5 (`@tailwindcss/vite`), Radix primitives in the shadcn/ui pattern (alert-dialog, dialog, dropdown-menu, radio-group, slot, tabs, toggle-group, tooltip), lucide-react 1.76.0, motion 14.14.0 |
| Fonts | `@fontsource/atkinson-hyperlegible-next` and `-mono` 5.3.0, self-hosted |
| Hashing | `@noble/hashes` 2.4.0 (SHA-256) |
| Tests | Vitest 5.1.1, fast-check 4.10.3, Testing Library, jsdom 31.0.1, Playwright 1.65.1, `@axe-core/playwright` 4.14.0 |
| Lint | ESLint 10.15.0, typescript-eslint 8.73.0 |
| Reference oracle | Python 3 standard library (`docs/reference/reference.py`; run here with Python 3.9.6) |

Node 24.21.0 was used for the runs below. The production build is one 529 kB script (161 kB gzipped).

## Built with Kiro
| Kiro feature | In this repo | What the log records |
|---|---|---|
| Specs | Ten in [`.kiro/specs/`](.kiro/specs) (EARS requirements, designs with correctness properties, task lists) | Eight built. **fhir-import** and **offline-pwa** are written but not built (cut for time) |
| Steering | Seven files in `.kiro/steering/`: product, tech, structure, clinical-safety, testing-pbt, ui-ux, demo-data | `clinical-safety.md` shaped the core: no tie-breakers, no invented values, escalation enforced in `validateResolution` |
| Hooks | Six in `.kiro/hooks/`: protect-contract, core-checks, traceability, ui-no-hex, task-done-checks, kiro-log | `protect-contract` blocked agent commands or edits nine times. No other hook is recorded as firing |
| Custom agents | `medgit-builder`, `safety-reviewer`, `ui-critic` in `.kiro/agents/` | `safety-reviewer` ran on route-form-compare tasks 3 to 7 and 9, two core fixes and submission-polish task 3, and recorded two FAILs, both fixed; `ui-critic` reviewed screenshots three times; no `medgit-builder` run is recorded |

**Provenance, as [`docs/KIRO_LOG.md`](docs/KIRO_LOG.md) states it.** The starter-pack specs, steering files, docs, fixtures and scripts were drafted with Claude before the build and loaded into Kiro. Two development tools were then used, in three phases:
- **Kiro (IDE), 19 to 21 Nov 2026:** project-bootstrap tasks 1 to 9 (toolchain, design tokens, theme provider, app shell and shadcn primitives, compliance script, README, data validation script).
- **Claude Code (Anthropic's CLI agent, not a Kiro product), from 21 Nov 2026:** most of the build after that: bootstrap tasks 10 to 12, all of the formulary-normaliser, merge-engine, history-audit, interop-export and review-ui specs, and the release. It followed the same Kiro specs, steering files and task lists; it did not run inside Kiro, so Kiro hooks and custom agents did not fire during that work.
- **The Kiro agent in Kiro IDE, from 25 Nov 2026:** the copy-deck step, route-form-compare tasks 0 to 13 and the review fixes after them, and submission-polish tasks 2 to 5 (for that last session the client was not checked).

Owner's statement in the log (30 Nov 2026): route-form-compare, fhir-import and offline-pwa were drafted by Claude Code through its extension inside Kiro IDE; submission-polish was drafted by Claude in a claude.ai chat.

## Verification
Counts from runs on 30 Nov 2026:

| Check | Command | Result |
|---|---|---|
| Unit, golden, component and property tests | `npm test` | 681 of 681 pass, 42 files |
| Golden tests (hand-written expected results) | `npx vitest run tests/golden` | 90 of 90 pass, 11 files |
| Property tests, 100 runs each | `npm run test:props` | 39 of 39 pass, 6 files |
| End-to-end, accessibility, responsive | `npm run e2e` | 134 of 134 pass (Chromium) |
| Requirement traceability | `node scripts/check-traceability.mjs --report` | 389 acceptance criteria; 315 cited by at least one test |
| Independent Python oracle | `python3 docs/reference/reference.py --check` | all ok: self-test 17 cases; clean 5 agreed / 0 conflicts, hero 3 / 6, messy 1 / 7, route-form 3 / 5 |

- **Criteria not cited by a test:** fhir-import (39) and offline-pwa (31), which are not built, and submission-polish 3.1 to 3.4, which are about the build log.
- **Golden data** in `data/scenarios/*.json` was written by hand and is never regenerated from the code; the oracle is a separate implementation of the merge rules.
- **Mutation audits.** The log records a deliberate break that made a property fail, with a shrunk counterexample, for P-N3, P-M2, P-M4, P-H3, P-I1, P-I4, P-RF1 to P-RF10 and P-U3. It records no such check for the other properties. One oracle mutation (absent form treated as equal to any form) first survived; a self-test was added and it then failed.
- **Accessibility.** `e2e/a11y.spec.ts` runs axe with the WCAG 2.0, 2.1 and 2.2 A and AA tags on Start, Reconcile, a midway state, the marker view, History and Messy, in light and dark, and fails on any serious or critical violation; it passed in the run above. The log records zero serious or critical violations with the form select in use, in both themes. Real screen readers (VoiceOver, NVDA) were not tested.

## Impact
- **Pharmacists and clinicians** see every disagreement at once instead of comparing lists line by line, and nothing is settled without them.
- **Reviewers and auditors** can see, for each line, which sign-off last changed it, the decision and its reason, and whether the record has been edited since.
- **Developers** get a worked example of strict, testable rules for a safety-sensitive workflow: a pure core, hand-written golden answers, an independent oracle and property tests.

What it is not: a clinical tool, a medical device or decision support. It uses synthetic data only, has no clinical validation and no regulatory status, and makes no claim to reduce errors or harm.

## Known limits
- Synthetic, structured input only: no free-text, document or OCR parsing. A 43-item synthetic formulary; no RxNorm, SNOMED or other real terminology.
- The FHIR export is a small subset with local code systems, not validated against a FHIR profile.
- Roles are a demo switch with no authentication. Roles in an imported case file are taken as written.
- SHA-256 without a key can be recomputed, so the chain detects edits but does not prove who made them. A commit stores only the latest decision per conflict, so an escalation before a stored decision cannot be re-checked.
- On import, a source that is in the file but has no claim on a conflict can end an escalation; the draft then discards that choice and keeps the conflict escalated.
- Display names come from the formulary and can name a form ("Amoxicillin capsule") that differs from the form a source states.
- "Salbutamol" with form "MDI" does not map, while "Salbutamol" with "inhaler" does, so the same medicine can show as two conflicts. This over-reports rather than hides.
- After a sign-off, rows read "Decided" (the head's decisions are carried forward) because the sources still disagree.
- A clinician may leave off a medicine whose field conflict is escalated; that conflict is then superseded without a pharmacist (a design choice from MERGE_SEMANTICS section 4).
- At 390 px only the summary counters stay at the top; the filter and view controls scroll.
- Opening a case with an escalated conflict already selected does not announce "Waiting for a pharmacist." until it is selected again.
- Form and route readers depend on the runtime's Unicode version for very new characters (the oracle's Python has Unicode 13.0, Node has 17.0). All fixtures are ASCII.

## Future work
| Item | Status |
|---|---|
| FHIR import | Planned: specified in `.kiro/specs/fhir-import/`, not built |
| Offline PWA | Planned: specified in `.kiro/specs/offline-pwa/`, not built |
| Real formulary and terminology service | Not built, not specified |
| Authenticated roles | Not built, not specified |
| EHR integration | Not built, not specified |
| Clinician usability study | Not done |

## Run locally
```bash
npm ci
npm run dev                  # http://localhost:5173
npm run typecheck && npm run lint && npm test
npm run test:props           # property tests, 100 runs each (FC_NUM_RUNS)
npx playwright install chromium && npm run e2e
npm run validate:data && npm run check:compliance && npm run check:traceability
python3 docs/reference/reference.py --check
```

## Repo map
```
.kiro/        specs (10), steering (7), hooks (6), custom agents (3)
src/core/     pure domain logic: normaliser, merge, resolution, history, case file, FHIR
src/ui/       React app: state, views, components, shell, design tokens
data/         synthetic formulary, four scenarios with golden expectations, hash vectors
tests/        golden, property, unit, component and architecture tests
e2e/          Playwright end-to-end, accessibility and screenshot tests
scripts/      data validation, compliance, traceability, hook scripts
docs/         PRD, architecture, merge semantics, UX spec, design system, build log, submission draft
```

## Licence and data
MIT. See [`LICENSE`](LICENSE).

Every patient, list, date and person in this repository is invented. Synthetic data only; not for clinical use. Real product names appear only as aliases in the synthetic formulary, never as endorsements.
