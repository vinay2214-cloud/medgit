# Design: submission-polish

## Overview
Small, local changes. No change to `src/core`. The limits note is copy plus one presentational component. The accessibility work adjusts attributes and focus handling in existing components and adds one Playwright test. The log is documentation.

## Limits note
- Add `copy.notice.limits` to `src/ui/copy.ts` with the copy-deck string (`docs/UX_SPEC.md` section 8.1): "Compares strength, frequency, status, dosage form and route, as written in each list. Form and route are not read from medicine names. Nothing else is checked."
- Render it in `src/ui/shell/SyntheticChip.tsx`'s neighbour in the review header, as a quiet text line, not a banner. It stays visible on the Reconcile view at all widths.

## Accessibility
- Conflict row: `aria-label` built from `copy` as "{drug name}, {conflict kind}".
- Live region: reuse `LiveRegion` in `src/ui/shell`; add messages for decided, escalated and blocked outcomes to `copy.ts`.
- Sign-off: while blocked, `aria-disabled="true"` plus `aria-describedby` pointing at the existing blocked-reason text. Keep the control focusable so the reason can be read.
- Focus: no positive `tabindex`; DOM order equals visual order; focus ring from the design tokens.

## Tests
- Unit: copy contains the limits text and no banned words (reuse the compliance script's word list).
- Playwright: `tests/e2e/keyboard-flow.spec.ts` drives Start to sign-off with the keyboard only and asserts the live-region messages.

## Log
Append a "submission-polish" section to `docs/KIRO_LOG.md` following requirement 3. The `kiro-log` manual hook may draft entries; the human checks each line against what happened before committing.
