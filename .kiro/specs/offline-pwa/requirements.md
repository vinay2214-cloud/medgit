# Requirements: offline-pwa

## Introduction
Make MedGit an installable web app that works with no network after its first load, makes no network calls of its own, and updates in a way that never throws away a person's unsaved work. The app is already a static build with self-hosted fonts and bundled data; this spec adds a web app manifest, icons, a small hand-written service worker, an update banner and a document that explains the update flow.

Read first: `.kiro/steering/tech.md` (no runtime network calls, no analytics), `.kiro/steering/ui-ux.md`, `.kiro/steering/clinical-safety.md` (synthetic notice), `docs/ARCHITECTURE.md` section on security, `.github/workflows/deploy-pages.yml`.

Terms: **app origin** is the origin the app was loaded from. **Scope** is the directory of `index.html` (the app is served from a sub-path on GitHub Pages, and other sites may share the origin). **Build id** is the first 7 characters of the precache hash defined in `design.md`. **Unsaved work** is defined in requirement 4.3.

Every criterion is checked by a golden test, a fast-check property, or an end-to-end test with fixed expectations; `design.md` names which.

## Requirements

### Requirement 1: Installable
**User Story:** As a pharmacist, I want to install MedGit like an app, so that I can open it from my desktop or home screen.

#### Acceptance Criteria
1. THE build SHALL include `manifest.webmanifest`, linked from `index.html`, with `name` "MedGit", `short_name` "MedGit", a `description` that contains "Synthetic data. Not for clinical use.", `start_url` "./", `scope` "./", `display` "standalone", and `theme_color` and `background_color` equal to values defined in `src/ui/styles/tokens.css`.
2. THE manifest SHALL list PNG icons of 192 and 512 pixels and one 512-pixel icon with purpose `maskable`, all drawn from the existing MedGit mark.
3. `index.html` SHALL include a `theme-color` meta element and an `apple-touch-icon` link.
4. WHEN the production build is served from a sub-path in Chromium, THE browser SHALL report no installability errors and no manifest errors.

### Requirement 2: Works offline
**User Story:** As a pharmacist on a ward with poor Wi-Fi, I want MedGit to keep working with no connection, so that I can finish a reconciliation.

#### Acceptance Criteria
1. WHEN the app has been loaded once online and the network is then unavailable, THE app SHALL open on reload and on a new visit to the start URL, and the full hero flow from the Start view to a signed-off commit, and both exports, SHALL work.
2. THE service worker SHALL precache every file of the production build except `sw.js` itself and source maps, including fonts, icons and the manifest.
3. WHILE offline, THE service worker SHALL answer a navigation request inside the scope with the cached `index.html`.
4. THE service worker SHALL be registered only in the production build, only when the browser supports service workers, and SHALL NOT be registered by `npm run dev`.
5. IF service-worker registration fails or is not supported, THEN THE app SHALL work online exactly as it does without this spec and SHALL NOT show an error.

### Requirement 3: No network calls
**User Story:** As a privacy reviewer, I want proof that MedGit sends nothing anywhere, so that I can trust it with synthetic case files and know it would not leak real ones.

#### Acceptance Criteria
1. THE app and the service worker SHALL NOT request any resource from an origin other than the app origin.
2. THE service worker SHALL request only the precache list (during install) and, for a same-origin GET it does not hold, pass the request through unchanged without storing the response.
3. THE service worker SHALL NOT handle requests that are cross-origin, not GET, or outside the scope.
4. THE Cache Storage used by MedGit SHALL contain only the files of the precache list; case files, imported files and app state SHALL NOT be written to it.
5. THE app SHALL NOT poll for updates or call `registration.update()` on a timer; update checks SHALL be only the ones the browser makes itself.
6. WHEN the full hero flow runs offline, no request SHALL fail for lack of network, and WHEN it runs online, every request SHALL be to the app origin.

### Requirement 4: Update flow
**User Story:** As a pharmacist in the middle of a reconciliation, I want a new version to wait for me, so that an update never wipes my decisions.

#### Acceptance Criteria
1. WHEN a new version is found, THE new service worker SHALL install in the background and wait, and SHALL NOT take control of an open page until the person asks for it.
2. WHILE a new version is waiting, THE app SHALL show an update banner with the copy-deck text and the buttons "Reload to update" and "Later".
3. THE app SHALL treat work as unsaved when there are working resolutions not yet committed, or when a commit, a decision or an import happened after the last case-file export or scenario load.
4. WHEN there is unsaved work, THE banner SHALL say so, SHALL offer "Save case file", and "Reload to update" SHALL require a second, explicit "Reload and lose unsaved work" step; WHEN there is none, one press SHALL be enough.
5. WHEN the person confirms the reload, THE app SHALL ask the waiting service worker to take over and SHALL reload the page exactly once after the new one takes control.
6. WHEN the person chooses "Later", THE banner SHALL hide until the next page load and the app SHALL keep working on the current version.
7. WHEN a new service worker activates, IT SHALL delete every cache whose name starts with `medgit-` and is not its own, and SHALL NOT delete any other cache.
8. THE footer SHALL show the build id of the running version, and it SHALL equal the suffix of the active cache name.

### Requirement 5: Documentation
**User Story:** As a maintainer or judge, I want the offline and update behaviour written down, so that I can predict what users see after a release.

#### Acceptance Criteria
1. `docs/OFFLINE.md` SHALL have the sections "What is stored", "Install", "Using MedGit offline", "How updates arrive", "Update banner", "Removing MedGit" and "Limits".
2. THE "Update banner" section SHALL quote the banner strings exactly as they appear in `src/ui/copy.ts`, and SHALL describe the steps of requirements 4.1 to 4.7 in order.
3. THE "How updates arrive" section SHALL explain that a GitHub Pages deploy reaches a user on their next visit while online, that the old version keeps running until they reload, and that nothing checks for updates in the background.
4. THE "Limits" section SHALL state that the first load needs a connection, that private windows may not keep the cache, and that clearing site data removes the installed copy.
5. THE README SHALL link to `docs/OFFLINE.md` and SHALL describe offline use in words that match it.

### Requirement 6: Notices and copy
**User Story:** As the product owner, I want the installed app to carry the same notices and plain language as the web page.

#### Acceptance Criteria
1. THE synthetic-data notice SHALL stay visible on every view when the app runs installed and offline.
2. EVERY new user-facing string SHALL come from `src/ui/copy.ts`, SHALL match the copy deck in `docs/UX_SPEC.md`, and SHALL NOT contain dosing advice or the words banned in `.kiro/steering/clinical-safety.md`.
3. THE update banner SHALL meet the UI rules of `.kiro/steering/ui-ux.md`: tokens only, an icon and words, visible focus, keyboard reachable, announced in the live region, and checked in light and dark at three widths.
