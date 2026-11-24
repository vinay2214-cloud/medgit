# Tasks: offline-pwa

Prerequisite: review-ui complete. If fhir-import is built, its import action also sets `dirtySinceSave`. Do not edit `requirements.md`, `docs/UX_SPEC.md` or `docs/DESIGN_SYSTEM.md`; if something is wrong, stop and ask. No new runtime dependency; record any dev dependency in `docs/KIRO_LOG.md` with one line of reason.
Each task ends with `npm run typecheck && npm run lint && npm run test`. Property tasks also run `npm run test:props:fast`, and `npm run test:props` (100 runs) before ticking.

- [ ] 0. Human gate (stop and ask; do not do this yourself)
  - Ask the human to add the copy-deck rows in design.md to `docs/UX_SPEC.md`.
  - _Requirements: 6.2_

- [ ] 1. Manifest and icons
  - `scripts/make-icons.mjs` renders `public/favicon.svg` to the three PNGs; commit the PNGs. Write `public/manifest.webmanifest` with colours copied from `tokens.css`; add the links and meta to `index.html`.
  - `tests/pwa/manifest.test.ts`.
  - _Requirements: 1.1, 1.2, 1.3_

- [ ] 2. Pure modules
  - `src/pwa/precache.ts`, `routing.ts`, `caches.ts`, and `src/ui/state/unsaved.ts`, with table tests. Extend `tests/architecture.test.ts` so `src/pwa` imports nothing from `src/ui`, `src/core` or `react`.
  - _Requirements: 2.2, 2.3, 3.2, 3.3, 4.3, 4.7, 4.8_

- [ ] 3. Service worker and build plugin
  - `src/pwa/sw.ts` and `scripts/pwa-plugin.mjs` per design.md; build-only. `tests/pwa/precache-build.test.ts`; `tests/pwa/no-polling.test.ts`. Add `sw.js` to the compliance script's other-origin check.
  - _Requirements: 2.2, 2.4, 3.1, 3.2, 3.3, 3.4, 3.5, 4.1, 4.7_

- [ ] 4. Properties
  - `tests/properties/pwa.props.test.ts`: P-PW1 to P-PW5 with their `// Validates: offline-pwa x.y` comments; extend the ui-state action generator for P-PW4.
  - _Requirements: 2.2, 2.3, 3.1, 3.2, 3.3, 3.4, 4.3, 4.7, 4.8_

- [ ] 5. Property audits (one per property; break the code in a scratch edit, watch the property fail and shrink, restore byte for byte, log it in `docs/KIRO_LOG.md` with the tool that ran it)
  - [ ] 5.1 Audit P-PW1: skip files from `public/`.
    - _Requirements: 2.2, 3.4_
  - [ ] 5.2 Audit P-PW2: hash paths only, not contents.
    - _Requirements: 4.8_
  - [ ] 5.3 Audit P-PW3: answer cross-origin GETs cache-first with network fallback.
    - _Requirements: 2.3, 3.1, 3.2, 3.3_
  - [ ] 5.4 Audit P-PW4: ignore commits made after the last export.
    - _Requirements: 4.3_
  - [ ] 5.5 Audit P-PW5: delete every cache other than the current one.
    - _Requirements: 4.7_

- [ ] 6. Registration and reducer
  - `src/ui/pwa/register.ts`; reducer actions `UPDATE_READY`, `UPDATE_LATER` and the `dirtySinceSave` flag; footer build id.
  - `tests/ui/unsaved.test.ts` with fixed action sequences.
  - _Requirements: 2.4, 2.5, 4.2, 4.3, 4.5, 4.6, 4.8_

- [ ] 7. Update banner
  - Only after task 0 is done. `UpdateBanner.tsx` with both states and the two-step reload; live-region announcement; tokens only.
  - Screenshots at 1440x900, 1024x768, 390x844 in light and dark; review them.
  - _Requirements: 4.2, 4.4, 4.6, 6.2, 6.3_

- [ ] 8. Offline and network end-to-end
  - `e2e/pwa.spec.ts` against `vite preview` under `/medgit/`: installability, offline reload and hero flow, request log online and offline, Cache Storage contents, dev server registers nothing, unsupported browser path, notice on every view offline.
  - _Requirements: 1.4, 2.1, 2.3, 2.4, 2.5, 3.1, 3.2, 3.3, 3.4, 3.6, 6.1_

- [ ] 9. Update end-to-end
  - `e2e/pwa-update.spec.ts` with a small test server that swaps build A for build B: waiting worker, banner, "Later", reload once, footer id, other-prefix cache kept, unsaved-work path with "Save case file", axe and keyboard.
  - _Requirements: 4.1, 4.2, 4.4, 4.5, 4.6, 4.7, 4.8, 6.3_

- [ ] 10. Documentation
  - Write `docs/OFFLINE.md` per design.md; update the README offline line and link. `tests/docs/offline-doc.test.ts`.
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_

- [ ] 11. Checkpoint
  - `npm run typecheck`, `lint`, `test`, `test:props`, `build`, `e2e`, `check:compliance`, `node scripts/check-traceability.mjs --strict`. Deploy to Pages only when the human asks, then rerun `e2e/pwa.spec.ts` against the live URL. Log in `docs/KIRO_LOG.md` which tool ran each task.
