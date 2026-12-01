# MedGit: demo script and Devpost draft

Draft for the owner to review, edit and submit. Nothing here has been submitted. Every claim is checkable in the repository; do not add outcome, savings, validation or regulatory claims.

- Live app: https://vinay2214-cloud.github.io/medgit/
- Source: https://github.com/vinay2214-cloud/medgit
- Demo video: not recorded yet (add the public YouTube link here and in the README when it exists)

---

## 1. Demo video (target 2:50, hard limit 3:00)

### Before recording
- Open the live URL in a fresh private window at 1920x1080, 100% zoom, bookmarks bar hidden, notifications off.
- Theme: Light (Theme menu, Light). Role: Clinician.
- Rehearse twice. The steps are exactly the Hero `demoScript` in `data/scenarios/hero.json`; the e2e test `e2e/hero.spec.ts` runs the same steps against the live site, so they are known to work.
- Have a second tab ready with the Clean scenario as a backup if anything goes wrong (Clean signs off with no decisions).
- Keep the Downloads folder visible for the export step.

### Script
| Time | On screen | Say |
|---|---|---|
| 0:00 | Start view | "When a patient leaves hospital, the hospital, the GP, the pharmacy and the patient often hold different lists of their medicines. Comparing them is done by hand." |
| 0:15 | Click **Open** on Hero | "MedGit treats this like git: each list is a branch, reconciling is a merge, and every disagreement is a conflict a person must decide." |
| 0:25 | Reconcile chart; point at the counters and a red seam | "Four sources, nine medicines. Brand names and units are normalised first: Thyronorm is levothyroxine, 0.05 milligrams equals 50 micrograms. Three medicines agree. Six do not, and each one gets a dashed seam." |
| 0:45 | Toggle **Markers**, then back to **Chart** | "Underneath it is a real merge: here are the conflicts as git markers, with every source's claim kept." |
| 0:55 | Metformin: choose Hospital value, reason "Confirmed with patient", Apply. Seam closes. | "Nothing is resolved automatically. A decision needs a value and a reason. The seam closes." |
| 1:15 | Amlodipine: **Escalate to pharmacist**. Show "Waiting for a pharmacist." Switch role to Pharmacist; choose Hospital value, "Per dispensing record". | "A clinician can escalate. Only a pharmacist can then decide, and the core enforces that, not just the screen." |
| 1:40 | Aspirin (GP, stopped), Cotrimoxazole (Include), Paracetamol (Hospital), Salbutamol (Include). Counter reaches 0. | "Include a medicine only one source knew about. Accept that the GP stopped aspirin. Each line in the reconciled list shows why it is there." |
| 2:00 | Message "Reconcile medicines at discharge", **Sign off**; short id appears | "Sign-off is a commit. Its id is a SHA-256 hash of the content, chained to the previous sign-off." |
| 2:10 | **View history**: Chain verified; Changes tab (3 added, aspirin status changed); List tab, **Last changed** | "History shows the log, what changed, and for each line when it last changed and the reason. Editing any past record breaks the chain check." |
| 2:30 | Export menu: Case file, then FHIR bundle | "The case saves and reloads as a file, and the signed-off list exports as a FHIR R4 MedicationStatement bundle." |
| 2:40 | Footer notice | "Deterministic rules, a person decides everything, every decision is recorded. Synthetic data only; this is a software demonstration, not for clinical use." |

### Video title and description
- Title: **MedGit: git merge for medication lists (Kiroween 2026)**
- Description: "MedGit compares a patient's medicine lists from the hospital, GP, pharmacy and patient the way git merges branches. Every disagreement becomes a conflict that a person decides with a reason; escalated items need a pharmacist; each sign-off is a hash-chained commit with a log, diff and last-changed view. Synthetic data only; not for clinical use. Live app: https://vinay2214-cloud.github.io/medgit/ Source: https://github.com/vinay2214-cloud/medgit"

---

## 2. Devpost write-up draft

**Name:** MedGit

**Tagline:** Git merge for medication lists: every disagreement visible, every decision made by a person, every sign-off on record.

**Category:** Frankenstein (version control stitched onto clinical medication reconciliation).

### Project description
<!-- Devpost project description. Keep under 450 words; every number comes from README "Verification" or docs/KIRO_LOG.md. -->
MedGit is git merge for medication lists: it compares the hospital, GP, pharmacy and patient versions of one person's medicines and shows every disagreement as a conflict. A person decides each conflict with a reason, and the signed-off list becomes a hash-chained commit with a history.

#### Inspiration
Patients moving between care settings often have several medicine lists, compared by hand. WHO describes half of all preventable harm in medical care as medication related ([source](https://www.who.int/news/item/16-09-2022-who-calls-for-urgent-action-by-countries-for-achieving-medication-without-harm)). Version control already manages divergent copies, so we stitched it onto medication reconciliation.

#### What it does
- Normalises each list against a 43-item synthetic formulary; unreadable text stays empty, never guessed.
- Merges by unanimity: anything the sources do not all agree on is a conflict.
- A person decides each conflict with a reason; only a pharmacist can decide an escalated one, enforced in the core.
- Sign-off is a SHA-256 commit chained to its parent.
- Exports a JSON case file and a FHIR R4 bundle. No backend, no runtime AI. Synthetic data only; not for clinical use.

#### How we built it with Kiro
- **Specs:** ten; eight built, fhir-import and offline-pwa written but not built.
- **Steering:** seven files.
- **Hooks:** six; protect-contract blocked agent commands or edits nine times. No other hook is recorded as firing.
- **Custom agents:** medgit-builder, safety-reviewer, ui-critic. safety-reviewer recorded two FAILs that the tests had passed, both fixed; ui-critic reviewed screenshots three times; no medgit-builder run is recorded.
- Kiro built project-bootstrap tasks 1 to 9. Claude Code (Anthropic's CLI agent, not a Kiro product) built most of the app from the same specs, outside Kiro, so hooks and agents did not fire. The Kiro agent in Kiro IDE built route-form-compare and submission-polish tasks 2 to 5 (`docs/KIRO_LOG.md`).

#### Challenges
Deciding that absence is a disagreement, and closing a gap where a hand-edited case file let a clinician decide an escalated conflict.

#### Accomplishments
- 681 Vitest tests (90 golden, 39 properties) and 134 Playwright tests pass; 315 of 389 acceptance criteria are cited by a test.
- A separate Python oracle agrees with the hand-written golden results.
- Deliberate breaks made 17 properties fail, as logged.

#### What we learned
- Write the contract first and protect it with a hook.
- Break the code on purpose; one oracle mutation survived and exposed a coverage gap.

#### What's next
FHIR import and an offline PWA are specified, not built. Not built: a real terminology service, authenticated roles, EHR integration, a clinician usability study.

#### Built With
TypeScript, React, Vite, Tailwind CSS, Radix UI, @noble/hashes, Vitest, fast-check, Playwright, axe-core, Python, Kiro, Claude Code, GitHub Pages.

### Judging criteria: where the evidence is
| Criterion | Evidence |
|---|---|
| Potential impact | A manual comparison whose result is rarely recorded (PRD section 2); the app shows every disagreement and records every decision. Limits stated plainly. |
| Technological implementation | Pure deterministic core, hash-chained history, 681 unit, golden, component and property tests and 134 end-to-end tests, all passing locally on 30 Nov; CI is configured to run both suites on push to main; e2e suites run against the live site on 21 Nov. |
| Design | Medication chart with one visual motif (the seam), colour contrast checked by axe's WCAG AA rule in light and dark, keyboard operation tested end to end, checked at 390, 1024 and 1440 px, no serious or critical axe violations (axe A and AA tags). |
| Innovation and idea | Version control's merge, conflict, commit and blame applied to medication reconciliation, with the safety rule that a person resolves every conflict. |
| Presentation | A demo script of the real flow, target 2:50 (video not recorded yet); README and docs state the scope and limits. |

### Screenshots to attach
Take these from the live site at 1440x900 (or run `npx playwright test e2e/hero.spec.ts e2e/screens.spec.ts`; images are written to `e2e/__screens__/`):
1. Start view. 2. Reconcile before decisions (six seams). 3. Midway with an escalated row and a closed seam. 4. After all decisions (reconciled list). 5. History with Last changed. 6. Reconcile at 390 px in dark.
