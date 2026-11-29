# Tasks: submission-polish

Prerequisite: project-bootstrap and review-ui complete. Do not edit `requirements.md` or `data/*`. Run these tasks in Kiro IDE so that hooks and agents run for real; do not log anything that did not happen.
Run after route-form-compare. If route-form-compare is not shipped, notice.limits must instead read: Compares strength, frequency and status only.

- [x] 1. Limits note
  - Add the copy string and render it beside the synthetic notice on the Reconcile view. Add a unit test for the text and the banned-word check.
  - Note (route-form-compare task 12, 27 Nov 2026): the rendering is done there. `copy.notice.limits` (the route-form-compare text) shows as a quiet line (`data-testid="limits-note"`) directly after the synthetic notice in the Reconcile view header, at every width. Tests: `tests/ui/copy.test.ts` (text, copy.ts only, banned words) and `e2e/route-form.spec.ts` (beside the notice at 1440, 1024 and 390). This task stays open for its own review when submission-polish runs.
  - Review (28 Nov 2026): ticked. route-form-compare task 12 did the rendering; no code changed here. `copy.notice.limits` equals the UX_SPEC 8.1 row (read with the file-read tool), and `ReconcileView.tsx` renders it right after the synthetic notice line. Existing tests cite all four criteria: `tests/ui/copy.test.ts` (1.1 text, 1.2 copy.ts only, 1.3 banned words; its own word list, not the compliance script's) and `e2e/route-form.spec.ts` (1.1 and 1.4 beside the notice at 1440 px on route-form and Hero; 1.4 visible at 1024 and 390 px). No new test was needed.
  - _Requirements: 1.1, 1.2, 1.3, 1.4_

- [x] 2. Keyboard and screen-reader pass
  - Add accessible names, live-region messages and the blocked sign-off description. Verify focus order and focus rings.
  - Add `tests/e2e/keyboard-flow.spec.ts` (keyboard-only, Start to sign-off).
  - Note (28 Nov 2026): the spec is `e2e/keyboard-flow.spec.ts`, because Playwright's `testDir` is `./e2e`. Unit tests in `tests/ui/keyboard-sr.test.tsx`. No new copy; see design.md "As built".
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_

- [x] 3. Safety review
  - Run the `safety-reviewer` custom agent on the diff. Fix any FAIL. Re-run until every invariant is PASS or the remaining risk is written down.
  - Note (28 Nov 2026): one run, PASS on all eight invariants; residual risks are in `docs/KIRO_LOG.md`.
  - _Requirements: 3.3_

- [x] 4. Kiro log
  - Write the submission-polish section of `docs/KIRO_LOG.md`: tasks run in Kiro IDE, hooks that fired and on which task, the agent result, and anything done outside Kiro.
  - _Requirements: 3.1, 3.2, 3.3, 3.4_

- [x] 5. Checkpoint
  - `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:props`, `npm run test:e2e`, `node scripts/check-traceability.mjs --strict`, `node scripts/check-compliance.mjs`. Commit with a plain message.
