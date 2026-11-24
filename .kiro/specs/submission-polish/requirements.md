# Requirements: submission-polish

## Introduction
Final polish before the Kiroween 2026 submission. Three small changes: state plainly what the comparison covers, make the conflict and sign-off flow usable by keyboard and screen reader, and record in `docs/KIRO_LOG.md` which Kiro features actually ran during this work.

Read first: `.kiro/steering/clinical-safety.md`, `docs/UX_SPEC.md`, `src/ui/copy.ts`, `docs/KIRO_LOG.md`.

## Requirements

### Requirement 1: Visible limits note
**User Story:** As a clinician reviewing a reconciliation, I want to see what MedGit does and does not compare, so that I do not assume it checks more than it does.

#### Acceptance Criteria
1. THE review view SHALL show a limits note stating that MedGit compares strength, frequency and status only, and does not compare route or dosage form.
2. THE limits note text SHALL come from `src/ui/copy.ts`, not from a literal in a component.
3. THE limits note SHALL NOT contain dosing advice, interaction claims or efficacy claims.
4. THE limits note SHALL remain visible beside the existing synthetic-data notice and SHALL NOT replace it.

### Requirement 2: Keyboard and screen-reader access
**User Story:** As a user who does not use a mouse, I want to review and decide every conflict and sign off using the keyboard and a screen reader, so that the safety flow is not mouse-only.

#### Acceptance Criteria
1. WHEN a user tabs through the reconcile view, THE focus order SHALL follow the visual order and every interactive control SHALL show a visible focus indicator.
2. EVERY conflict row SHALL expose an accessible name that includes the medicine name and its conflict kind.
3. WHEN a decision is recorded, escalated or blocked, THE live region SHALL announce the outcome in plain words.
4. THE sign-off control SHALL, while sign-off is blocked, expose the reason it is blocked to assistive technology.
5. THE end-to-end test suite SHALL include a keyboard-only run from Start to sign-off.

### Requirement 3: Honest Kiro log
**User Story:** As a judge reading the repository, I want the Kiro log to match what really happened, so that I can trust the submission.

#### Acceptance Criteria
1. THE `docs/KIRO_LOG.md` entries for this spec SHALL state which tasks were run in Kiro IDE and which were not.
2. THE log SHALL name each Kiro hook that fired during this spec, with the task it fired on, and SHALL leave a hook out if it did not fire.
3. THE log SHALL state whether the `safety-reviewer` custom agent was run, and quote its PASS or FAIL result per invariant if it was.
4. THE log SHALL NOT attribute to Kiro any change made with another tool.
