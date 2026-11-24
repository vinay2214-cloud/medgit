# Design: offline-pwa

## Overview
No new runtime dependency. A hand-written service worker is small enough to read in one sitting, and every rule in it can be tested as a pure function. A Workbox-based plugin was considered and rejected: it adds runtime caching strategies this app must not use (requirement 3.2) and a large generated file that is hard to audit.

```
public/manifest.webmanifest         static manifest (requirement 1.1)
public/icons/icon-192.png, icon-512.png, icon-maskable-512.png
src/pwa/precache.ts                 pure: buildPrecache(files) -> { urls, hash, cacheName, buildId }
src/pwa/routing.ts                  pure: decide(request, scope, precached) -> 'shell' | 'cache' | 'pass'
src/pwa/caches.ts                   pure: cachesToDelete(names, current) -> string[]
src/pwa/sw.ts                       the worker: wires the three pure modules to install, activate, fetch, message
src/ui/pwa/register.ts              registration, waiting detection, takeover and reload-once
src/ui/pwa/UpdateBanner.tsx         the banner
src/ui/state/unsaved.ts             pure: hasUnsavedWork(state)
scripts/pwa-plugin.mjs              Vite plugin (build only): builds sw.ts to dist/sw.js and injects the precache list
scripts/make-icons.mjs              one-off: renders favicon.svg to the three PNGs with Playwright (already a dev dependency)
docs/OFFLINE.md
```
`src/pwa` imports nothing from `src/ui`, `react` or `src/core`; `tests/architecture.test.ts` gains that rule.

## Precache and versioning
At `generateBundle` (after all assets are emitted) the plugin collects every output file and every `public/` file, drops `sw.js` and `*.map`, and calls `buildPrecache`:
- `urls`: relative paths (`./assets/index-abc.js`, `./index.html`, `./`), sorted by code unit.
- `hash`: SHA-256 (from `@noble/hashes`, already a dependency) over the sorted list of `path + '\0' + sha256(content)` joined with `\n`.
- `cacheName`: `medgit-` + `hash`; `buildId`: first 7 characters of `hash`.
The plugin writes `dist/sw.js` with the list and cache name inlined, and defines `import.meta.env.VITE_BUILD_ID` for the footer. Because the hash depends only on file contents, the same source builds the same `sw.js`, and any changed byte gives a new version (which is what makes the browser see an update).

## Service worker
- `install`: open `cacheName`, `addAll(urls)` with `{ cache: 'reload' }` so the HTTP cache cannot serve stale files. No `skipWaiting()` here (requirement 4.1).
- `activate`: delete `cachesToDelete(await caches.keys(), cacheName)` (names starting with `medgit-` other than the current one); then `clients.claim()` only if no client was controlled before (first install), so an open page is never taken over silently.
- `fetch`: `decide(request, scope, precachedSet)`:
  - cross-origin, non-GET, or outside scope: `'pass'` and the worker does not call `respondWith` at all (requirement 3.3);
  - `mode === 'navigate'` inside scope: `'shell'`, respond with cached `./index.html`;
  - URL in the precache list (query string ignored): `'cache'`, respond from cache, falling back to `fetch` if missing;
  - any other same-origin GET in scope: `'pass'`, no `respondWith`, nothing stored (requirement 3.2).
- `message`: `{ type: 'SKIP_WAITING' }` from a client calls `skipWaiting()`. Nothing else.
- No `periodicsync`, `sync`, `push` or `setInterval`.

## Registration and update flow (page side)
```
if (import.meta.env.PROD && 'serviceWorker' in navigator)
  navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).catch(() => {})   // 2.4, 2.5
on registration: if reg.waiting -> dispatch UPDATE_READY
                 reg.addEventListener('updatefound', when installing.state === 'installed' && navigator.serviceWorker.controller -> UPDATE_READY)
confirmReload(): reg.waiting.postMessage({ type: 'SKIP_WAITING' });
                 navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload(); } })
```
The browser itself checks `sw.js` on navigation; the page never calls `update()` (requirement 3.5).

Reducer additions: `UPDATE_READY`, `UPDATE_LATER`, and a `dirtySinceSave` flag set by `APPLY_RESOLUTION`, `COMMIT`, `IMPORT_FHIR_SOURCES` (fhir-import) and `IMPORT_CASE_FILE`, cleared by `EXPORT_CASE_FILE` and `LOAD_SCENARIO`. `hasUnsavedWork(state) = state.resolutions.length > 0 || state.dirtySinceSave`.

## Update banner
A quiet bar under the header (not a modal), `role="status"`, icon `RefreshCw` plus words, tokens only, announced once through `LiveRegion`.

Two states:
1. No unsaved work: text `update.ready`; buttons "Reload to update", "Later".
2. Unsaved work: text `update.readyUnsaved`; buttons "Save case file", "Reload to update", "Later". Pressing "Reload to update" swaps it for "Reload and lose unsaved work" and "Keep working"; focus moves to "Keep working" so the destructive choice is never the default. No `window.confirm`.

### Copy deck additions (need the human to add them to `docs/UX_SPEC.md` first)
| Key | Text |
|---|---|
| update.ready | A new version of MedGit is ready. |
| update.readyUnsaved | A new version of MedGit is ready. You have work that is not saved. Save a case file first, or it will be lost when you reload. |
| update.reload | Reload to update |
| update.later | Later |
| update.save | Save case file |
| update.confirmLose | Reload and lose unsaved work |
| update.keep | Keep working |
| footer.version | Version {buildId} |
| manifest.description | Git merge for medicine lists. Synthetic data. Not for clinical use. |

## `docs/OFFLINE.md` outline
What is stored (the precache list, nothing else; never case files or imports) · Install (Chromium, Edge, Safari "Add to Dock" / "Add to Home Screen") · Using MedGit offline · How updates arrive (deploy, next online visit, browser fetches `sw.js`, new version waits) · Update banner (the strings above, the two states, what each button does, reload once) · Removing MedGit (uninstall, clear site data; other sites on the same origin are not affected) · Limits.

## Correctness properties (fast-check)
Generators: `genFileSet` (1 to 30 files with random paths under `assets/`, `icons/`, root, random byte contents, sometimes `sw.js` and `.map` files); `genRequest` (method from GET, POST, HEAD; mode from navigate, cors, no-cors; URL from the app origin inside and outside scope, other origins, with and without query strings); `genCacheNames` (mix of `medgit-<hex>`, other prefixes, the current name); action sequences from the ui-state generator (review-ui P-U1) extended with the new actions.

- **P-PW1 Precache completeness and order independence.** For any file set, `urls` contains every file except `sw.js` and `.map` files, plus `./`, each once, sorted; any permutation of the input gives the same result. Validates: offline-pwa 2.2, 3.4.
- **P-PW2 Version sensitivity.** Changing one byte of any precached file changes `hash`, `cacheName` and `buildId`; renaming nothing and changing nothing keeps them; changing only a `.map` file keeps them; `buildId` is the first 7 characters of the hex hash and the suffix of `cacheName`. Validates: offline-pwa 4.8.
- **P-PW3 Request routing.** For any request: cross-origin, non-GET or out-of-scope gives `'pass'`; a same-origin in-scope navigation gives `'shell'`; a precached URL (with any query string) gives `'cache'`; every other same-origin in-scope GET gives `'pass'`. No input gives a decision that would fetch another origin or store a response. Validates: offline-pwa 2.3, 3.1, 3.2, 3.3.
- **P-PW4 Unsaved work.** For any action sequence, `hasUnsavedWork` is true if and only if there are uncommitted resolutions, or the last of {decision, commit, import} came after the last of {case-file export, scenario load}. Validates: offline-pwa 4.3.
- **P-PW5 Cache clean-up.** For any list of cache names and current name, `cachesToDelete` returns exactly the names that start with `medgit-` and differ from the current name, never the current one and never a name with another prefix. Validates: offline-pwa 4.7.

### Mutation audit (one per property)
| Property | Scratch mutation |
|---|---|
| P-PW1 | skip files that came from `public/` |
| P-PW2 | hash the file paths only, not the contents |
| P-PW3 | answer cross-origin GETs cache-first with a network fallback |
| P-PW4 | ignore commits made after the last export |
| P-PW5 | delete every cache other than the current one |

## Test matrix (every criterion)
| Criterion | Golden or end-to-end test (fixed expectations) | Property |
|---|---|---|
| 1.1, 1.2, 1.3 | `tests/pwa/manifest.test.ts`: manifest fields, colours equal `tokens.css` values, icon files exist with the stated pixel sizes (PNG header), `index.html` links | |
| 1.4 | `e2e/pwa.spec.ts`: CDP `Page.getInstallabilityErrors` and `Page.getAppManifest` errors are empty, served under `/medgit/` | |
| 2.1, 2.3 | `e2e/pwa.spec.ts`: load once, `context.setOffline(true)`, reload, open start URL in a new page, run the hero flow to commit, both downloads | P-PW3 |
| 2.2 | `tests/pwa/precache-build.test.ts`: after `npm run build`, the inlined list equals the `dist/` file list minus `sw.js` and maps | P-PW1 |
| 2.4, 2.5 | `e2e/pwa.spec.ts` against the dev server: no registration; a page with `serviceWorker` removed works and shows no error | |
| 3.1, 3.2, 3.3, 3.6 | `e2e/pwa.spec.ts`: record every request online and offline; all to the app origin; offline, no `requestfailed` | P-PW3 |
| 3.4 | `e2e/pwa.spec.ts`: after importing a case file and exporting both files, Cache Storage keys equal the precache list | P-PW1 |
| 3.5 | `tests/pwa/no-polling.test.ts`: source scan finds no `update()` call, `setInterval` or `periodicsync` under `src/pwa` and `src/ui/pwa` | |
| 4.1, 4.2, 4.5, 4.6 | `e2e/pwa-update.spec.ts`: a test server serves build A, then build B (a copy of A with one changed asset and a rebuilt `sw.js`); navigate; banner appears; page still controlled by A until "Reload to update"; exactly one reload; footer shows B's build id; "Later" hides the banner and A keeps working | |
| 4.3 | `tests/ui/unsaved.test.ts`: fixed action sequences | P-PW4 |
| 4.4 | `e2e/pwa-update.spec.ts`: with an uncommitted decision, the two-step reload and "Save case file" download | |
| 4.7 | `e2e/pwa-update.spec.ts`: a cache named `other-site-cache` created by the test survives the update, A's cache is gone | P-PW5 |
| 4.8 | `e2e/pwa-update.spec.ts` footer text equals `caches.keys()` suffix | P-PW2 |
| 5.1 to 5.4 | `tests/docs/offline-doc.test.ts`: headings present in order, every `update.*` string from `copy.ts` appears verbatim, required statements present | |
| 5.5 | `tests/docs/offline-doc.test.ts`: README links `docs/OFFLINE.md` | |
| 6.1 | `e2e/pwa.spec.ts`: notice visible on each view offline | |
| 6.2 | `tests/ui/copy.test.ts`: fixed strings, banned-word scan | |
| 6.3 | `e2e/pwa-update.spec.ts`: axe in light and dark, keyboard path, live-region text; screenshots reviewed | |

## Deployment
No change to `deploy-pages.yml` beyond what the build produces. GitHub Pages serves `sw.js` with a short cache lifetime; the worker is registered with `updateViaCache: 'none'` so the browser always checks the real file. Add `sw.js` to the compliance script's list of files that must not reference another origin.
