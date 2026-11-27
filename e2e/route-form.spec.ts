/**
 * The "Dosage form and route" scenario in the browser: opened from the Start view (and, as an additional test,
 * imported as a case file built from the fixture's raw sources), FORM and ROUTE conflicts in the chart and strip,
 * the select placeholder and keyboard path, escalation, markers, the limits note, and History after two sign-offs.
 * Strings typed by hand from the copy deck (docs/UX_SPEC.md 8 and 8.1).
 * Screenshots of every new state go to e2e/__screens__/route-form-* (git-ignored).
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { routeFormCaseFile } from './helpers/routeFormCase';

const LIMITS = 'Compares strength, frequency, status, dosage form and route, as written in each list. Form and route are not read from medicine names. Nothing else is checked.';
const live = (page: Page) => page.locator('[role="status"][aria-live="polite"]');

let consoleErrors: string[] = [];
test.beforeEach(({ page }) => {
  consoleErrors = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') consoleErrors.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
});
test.afterEach(() => {
  expect(consoleErrors).toEqual([]);
});

async function openRouteForm(page: Page) {
  await page.goto('./');
  await page.getByTestId('scenario-open-route-form').click();
  await expect(page.getByTestId('counter-open')).toHaveText('5 to decide');
}

/** Press Tab until the target has focus; fails if it is not reachable within `max` presses. */
async function tabTo(page: Page, target: Locator, max = 60) {
  for (let i = 0; i < max; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(target).toBeFocused();
}

/**
 * A key held for 50 ms, as a person presses it. The Radix radio group moves focus in a timeout and checks the
 * item only while the arrow key is still down, so an instant press-and-release moves focus without checking.
 */
async function holdKey(page: Page, key: string) {
  await page.keyboard.down(key);
  await page.waitForTimeout(50);
  await page.keyboard.up(key);
}

async function decide(page: Page, row: string, option: string, reason = 'CLINICAL_JUDGEMENT') {
  await page.getByTestId(`row-${row}`).click();
  await page.getByTestId(option).click();
  await page.getByTestId('reason-select').selectOption(reason);
  await page.getByTestId('apply').click();
}

async function signOff(page: Page, message: string) {
  await page.getByTestId('commit-message').fill(message);
  await page.getByTestId('sign-off').click();
  await expect(page.getByTestId('commit-success')).toBeVisible();
}

/** The visible form and route words of one cell (the sr-only field names are left out). */
const formRoute = (page: Page, row: string, source: string) => page.getByTestId(`cell-${row}-${source}`).getByTestId(`formroute-${source}`).locator('[data-field]');

test.describe('wide layout', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  // Validates: review-ui 1.2, 1.3, route-form-compare 6.1, 6.2, 6.5, submission-polish 1.1, 1.4
  test('opened from the Start view: forms and routes in the cells, Form and Route pills, the limits note beside the notice', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByTestId('scenario-open-hero')).toBeFocused();
    // keyboard: Hero, Clean, Messy, then Dosage form and route
    await tabTo(page, page.getByTestId('scenario-open-route-form'), 3);
    await expect(page.getByTestId('scenario-open-route-form')).toHaveAccessibleName('Open Dosage form and route');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('counter-open')).toHaveText('5 to decide');
    await expect(page.getByTestId('counter-agreed')).toHaveText('3 agreed');
    await expect(page.locator('h1')).toHaveText('Dosage form and route');
    await expect(live(page)).toHaveText('Dosage form and route opened. 5 to decide.');

    const notice = page.getByText('Sample Patient D. SYNTHETIC DATA.', { exact: false });
    await expect(notice).toBeVisible();
    await expect(page.getByTestId('limits-note')).toHaveText(LIMITS);
    // beside the notice: the next element after it, in the same header block
    expect(await page.getByTestId('limits-note').evaluate((el) => el.previousElementSibling?.textContent ?? '')).toContain('SYNTHETIC DATA');
    await expect(page.getByText('Synthetic data. Not for clinical use.')).toBeVisible();

    await expect(formRoute(page, 'amoxicillin-cap', 'gp')).toHaveText(['Tablet']);
    await expect(formRoute(page, 'amoxicillin-cap', 'hospital')).toHaveText(['Capsule']);
    await expect(formRoute(page, 'amoxicillin-cap', 'pharmacy')).toHaveText(['Not stated']);
    await expect(formRoute(page, 'omeprazole-cap', 'gp')).toHaveText(['Not stated']);
    await expect(formRoute(page, 'salbutamol-inhaler', 'pharmacy')).toHaveText(['Inhaler', 'Oral']);
    await expect(formRoute(page, 'metformin-tab', 'gp')).toHaveText(['Tablet', 'Oral']);
    // the field names are read out, so "Not stated" says what is missing
    await expect(page.getByTestId('cell-amoxicillin-cap-pharmacy').getByTestId('formroute-pharmacy')).toHaveText('Form Not stated');
    await expect(page.getByTestId('cell-atorvastatin-tab-gp').getByTestId('formroute-gp')).toHaveCount(0);

    await expect(page.getByTestId('chart').locator('[data-kind="FORM"]')).toHaveCount(2);
    await expect(page.getByTestId('chart').locator('[data-kind="ROUTE"]')).toHaveCount(2);
    await expect(page.getByTestId('row-amoxicillin-cap').locator('[data-kind="FORM"]')).toHaveText('Form');
    await expect(page.getByTestId('row-salbutamol-inhaler').locator('[data-kind="ROUTE"]')).toHaveText('Route');
    await expect(page.getByTestId('row-amoxicillin-cap')).toHaveAttribute('aria-label', /\. Form conflict\. To decide\.$/);
    await expect(page.getByTestId('row-omeprazole-cap')).toHaveAttribute('aria-label', /\. Route conflict\. To decide\.$/);
    await expect(page.getByTestId('row-paracetamol-tab')).toHaveAttribute('aria-label', /\. Not on every list and Form conflict\. To decide\.$/);
  });

  // Validates: route-form-compare 6.3, 6.6, submission-polish 2.3
  test('keyboard only: pick a custom form from the select, give a reason, apply, and hear the result', async ({ page }) => {
    await openRouteForm(page);
    const firstRow = page.locator('[role="row"][tabindex="0"]');
    await tabTo(page, firstRow);
    await expect(page.getByTestId('row-amoxicillin-cap')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('strip')).toHaveAttribute('data-conflict', 'amoxicillin-cap::FORM');
    const name = (await page.getByTestId('strip').locator('h2').innerText()).trim();

    await tabTo(page, page.getByTestId('option-choose-gp'));
    for (let i = 0; i < 3; i++) await holdKey(page, 'ArrowDown');
    await expect(page.getByTestId('option-custom')).toBeFocused();
    await expect(page.getByTestId('option-custom')).toHaveAttribute('data-state', 'checked');

    const select = page.getByTestId('custom-form');
    await page.keyboard.press('Tab');
    await expect(select).toBeFocused();
    await expect(select).toHaveValue('');
    await expect(select.locator('option:checked')).toHaveText('Choose a form');
    await expect(select).toHaveAccessibleName(/^Form/);
    await expect(select.locator('option')).toHaveText(['Choose a form', 'Tablet', 'Capsule', 'Inhaler', 'Injection', 'Syrup', 'Oral solution', 'Oral suspension', 'Cream', 'Ointment', 'Eye drops', 'Patch']);
    // native select typeahead; ArrowDown opens the picker on macOS instead of changing the value
    await page.keyboard.type('Oral susp');
    await expect(select).toHaveValue('oral-suspension');
    await expect(select).toBeFocused();

    await page.keyboard.press('Tab');
    await expect(page.getByTestId('reason-select')).toBeFocused();
    await page.keyboard.type('Per disp');
    await expect(page.getByTestId('reason-select')).toHaveValue('PER_DISPENSING_RECORD');
    await tabTo(page, page.getByTestId('apply'), 4);
    await page.keyboard.press('Enter');

    await expect(page.getByTestId('counter-open')).toHaveText('4 to decide');
    await expect(live(page)).toHaveText(`${name}: Form decided. 4 to decide.`);
    await expect(page.getByTestId('merged-line-amoxicillin-cap')).toContainText('Entered by hand');
    await expect(page.getByTestId('row-amoxicillin-cap')).toHaveAttribute('data-state', 'resolved');
    // focus moved on to the next open difference
    await expect(page.getByTestId('row-omeprazole-cap')).toBeFocused();
  });

  // Validates: route-form-compare 4.5, 6.2, 6.3, submission-polish 2.3
  test('a ROUTE conflict escalated by a clinician waits for a pharmacist, who then decides it', async ({ page }) => {
    await openRouteForm(page);
    await page.getByTestId('row-omeprazole-cap').click();
    await expect(page.getByTestId('claim-gp')).toContainText('Not stated');
    const name = (await page.getByTestId('strip').locator('h2').innerText()).trim();
    await page.getByTestId('escalate').click();
    // the announced count is the counter's (review-ui 3.2, 3.3)
    await expect(live(page)).toHaveText(`${name}: escalated to a pharmacist. 4 to decide.`);
    await expect(page.getByTestId('counter-open')).toHaveText('4 to decide');
    await expect(page.getByTestId('counter-escalated')).toHaveText('1 escalated');
    await expect(page.getByTestId('row-omeprazole-cap')).toHaveAttribute('data-state', 'escalated');
    await expect(page.getByTestId('row-omeprazole-cap').locator('[data-pill-state="escalated"]')).toHaveText('With pharmacist');
    await page.getByTestId('row-omeprazole-cap').click();
    await expect(page.getByTestId('waiting')).toHaveText('Waiting for a pharmacist.');
    await expect(page.getByTestId('option-choose-hospital')).toBeDisabled();

    await page.getByTestId('role-pharmacist').click();
    await expect(page.getByTestId('option-choose-hospital')).toBeEnabled();
    await page.getByTestId('option-choose-hospital').click();
    await page.getByTestId('reason-select').selectOption('PER_DISCHARGE_SUMMARY');
    await page.getByTestId('apply').click();
    await expect(live(page)).toHaveText(`${name}: Route decided. 4 to decide.`);
    await expect(page.getByTestId('row-omeprazole-cap')).toHaveAttribute('data-state', 'resolved');
  });

  // Validates: route-form-compare 5.7, 6.2
  test('the markers view shows FORM and ROUTE blocks with Form and Route pills', async ({ page }) => {
    await openRouteForm(page);
    await page.getByTestId('view-markers').click();
    const form = page.getByTestId('marker-amoxicillin-cap::FORM');
    await expect(form.locator('pre')).toContainText('amoxicillin-cap  FORM');
    await expect(form.locator('pre')).toContainText('<<<<<<< gp');
    await expect(form.locator('pre')).toContainText('>>>>>>> pharmacy');
    await expect(form.locator('[data-kind="FORM"]')).toHaveText('Form');
    const route = page.getByTestId('marker-salbutamol-inhaler::ROUTE');
    await expect(route.locator('pre')).toContainText('salbutamol-inhaler  ROUTE');
    await expect(route.locator('[data-kind="ROUTE"]')).toHaveText('Route');
    await route.click();
    await expect(page.getByTestId('strip')).toHaveAttribute('data-conflict', 'salbutamol-inhaler::ROUTE');
  });

  // Validates: route-form-compare 5.1, 6.1, review-ui 7.1, 9.3, 9.4, 9.5, 16.2
  test('History shows a form and a route change between two sign-offs, in copy-deck words', async ({ page }) => {
    await openRouteForm(page);
    await decide(page, 'amoxicillin-cap', 'option-choose-hospital');
    await decide(page, 'omeprazole-cap', 'option-choose-hospital');
    await decide(page, 'paracetamol-tab', 'option-include');
    await page.getByTestId('row-paracetamol-tab').click();
    await page.getByTestId('strip-tab-FORM').click();
    await page.getByTestId('option-choose-hospital').click();
    await page.getByTestId('reason-select').selectOption('CLINICAL_JUDGEMENT');
    await page.getByTestId('apply').click();
    await decide(page, 'salbutamol-inhaler', 'option-choose-gp');
    await expect(page.getByTestId('counter-open')).toHaveText('0 to decide');
    // the strip resets after an accepted decision, so the same decision cannot be applied twice by accident
    await expect(page.getByTestId('strip')).toHaveAttribute('data-conflict', 'salbutamol-inhaler::ROUTE');
    await expect(page.getByTestId('option-choose-gp')).toHaveAttribute('data-state', 'unchecked');
    await expect(page.getByTestId('reason-select')).toHaveValue('');
    await expect(page.getByTestId('apply')).toBeDisabled();
    await signOff(page, 'Reconcile forms and routes');
    // the Reconciled list shows the decided form and route (review-ui 7.1)
    const words = (testId: string) => page.getByTestId(testId).locator('[data-field]');
    await expect(words('merged-formroute-amoxicillin-cap')).toHaveText(['Capsule', 'Not stated']);
    await expect(words('merged-formroute-omeprazole-cap')).toHaveText(['Not stated', 'Oral']);
    await expect(words('merged-formroute-metformin-tab')).toHaveText(['Tablet', 'Oral']);
    await expect(page.getByTestId('merged-formroute-atorvastatin-tab')).toHaveCount(0);
    // a second look: change one form and one route, then sign off again
    await decide(page, 'amoxicillin-cap', 'option-choose-gp', 'VERIFIED_WITH_PRESCRIBER');
    await decide(page, 'omeprazole-cap', 'option-choose-gp', 'VERIFIED_WITH_PRESCRIBER');
    await signOff(page, 'Correct amoxicillin form and omeprazole route');
    // GP states no route for omeprazole: decided to "not stated", so both words read "Not stated"
    await expect(words('merged-formroute-omeprazole-cap')).toHaveText(['Not stated', 'Not stated']);
    await page.getByTestId('history-link').click();
    await expect(page.getByTestId('chain-status')).toHaveText('Chain verified');
    // the History List and its "Last changed" lines show them too (review-ui 9.3, 9.4)
    await page.getByTestId('tab-list').click();
    await expect(words('list-formroute-amoxicillin-cap')).toHaveText(['Tablet', 'Not stated']);
    await expect(words('list-formroute-omeprazole-cap')).toHaveText(['Not stated', 'Not stated']);
    await page.getByTestId('toggle-last-changed').click();
    await expect(page.getByTestId('blame-omeprazole-cap')).toBeVisible();
    // the blame label (history.lastChangedIn), with the short id alone in its code element (review-ui 9.4, 9.5)
    const blamed = (await page.getByTestId('blame-commit-omeprazole-cap').textContent()) ?? '';
    expect(blamed).toMatch(/^[0-9a-f]{7}$/);
    await expect(page.getByTestId('blame-omeprazole-cap')).toContainText(`Last changed in ${blamed} Decided in `);
    await expect(words('list-formroute-omeprazole-cap')).toHaveText(['Not stated', 'Not stated']);
    await expect(page.getByTestId('list-formroute-atorvastatin-tab')).toHaveCount(0);
    await page.getByTestId('tab-changes').click();
    const form = page.getByTestId('diff-changed-amoxicillin-cap-form');
    await expect(form.locator('span.text-small')).toHaveText('Form');
    await expect(page.getByTestId('diff-changed-omeprazole-cap-route').locator('span.text-small')).toHaveText('Route');
    await expect(form).toContainText('Capsule');
    await expect(form).toContainText('Tablet');
    const route = page.getByTestId('diff-changed-omeprazole-cap-route');
    await expect(route).toContainText('Oral');
    await expect(route).toContainText('Not stated');
    await expect(page.getByTestId('changes-panel')).not.toContainText('null');
  });

  // Validates: route-form-compare 5.4, 6.1, 6.2
  test('additional: a case file built from the fixture raw sources imports and shows the same conflicts', async ({ page }) => {
    await page.goto('./');
    await page.getByTestId('import-input').setInputFiles(routeFormCaseFile());
    await expect(page).toHaveURL(/#\/reconcile$/);
    await expect(page.getByTestId('counter-open')).toHaveText('5 to decide');
    await expect(page.getByTestId('chart').locator('[data-kind="FORM"]')).toHaveCount(2);
    await expect(page.getByTestId('chart').locator('[data-kind="ROUTE"]')).toHaveCount(2);
    await expect(formRoute(page, 'amoxicillin-cap', 'pharmacy')).toHaveText(['Not stated']);
    await expect(page.getByTestId('limits-note')).toHaveText(LIMITS);
  });

  // Validates: route-form-compare 6.7, submission-polish 1.4
  test('Hero shows no Form or Route pill, and the limits note sits beside its notice', async ({ page }) => {
    await page.goto('./');
    await page.getByTestId('scenario-open-hero').click();
    await expect(page.getByTestId('counter-open')).toHaveText('6 to decide');
    await expect(page.locator('[data-kind="FORM"], [data-kind="ROUTE"]')).toHaveCount(0);
    await expect(page.getByTestId('limits-note')).toHaveText(LIMITS);
  });
});

for (const [width, height] of [
  [1024, 768],
  [390, 844],
] as const) {
  test.describe(`${width}px`, () => {
    test.use({ viewport: { width, height } });

    // Validates: review-ui 6.5, 13.2, 13.3
    test(`at ${width}px, after the last decision the sheet closes and focus is on the sign-off message`, async ({ page }) => {
      await openRouteForm(page);
      await decide(page, 'amoxicillin-cap', 'option-choose-hospital');
      await decide(page, 'omeprazole-cap', 'option-choose-hospital');
      await decide(page, 'paracetamol-tab', 'option-include');
      // the paracetamol FORM conflict is selected next, in the reopened row
      await page.getByTestId('row-paracetamol-tab').click();
      await page.getByTestId('strip-tab-FORM').click();
      await page.getByTestId('option-choose-hospital').click();
      await page.getByTestId('reason-select').selectOption('CLINICAL_JUDGEMENT');
      await page.getByTestId('apply').click();
      await decide(page, 'salbutamol-inhaler', 'option-choose-gp');
      await expect(page.getByTestId('counter-open')).toHaveText('0 to decide');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.getByTestId('commit-message')).toBeFocused();
      // and stays there once the close animation is over
      await page.waitForTimeout(400);
      await expect(page.getByTestId('commit-message')).toBeFocused();
    });

    // Validates: route-form-compare 6.5, submission-polish 1.4
    test(`the limits note is visible at ${width}px and the page does not scroll sideways`, async ({ page }) => {
      await openRouteForm(page);
      await expect(page.getByTestId('limits-note')).toBeVisible();
      await expect(page.getByTestId('limits-note')).toHaveText(LIMITS);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBe(0);
    });
  });
}

// ---------------------------------------------------------------- axe on the new states

async function axeSerious(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${label}: ${v.id} ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
}

for (const theme of ['light', 'dark'] as const) {
  // Validates: route-form-compare 6.1, 6.2, 6.3
  test(`axe: route-form Reconcile (FORM strip, custom select, escalated, decided) and Markers in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await openRouteForm(page);
    const found: string[] = [];
    await page.getByTestId('row-amoxicillin-cap').click();
    found.push(...(await axeSerious(page, 'form-strip')));
    await page.getByTestId('option-custom').click();
    await page.getByTestId('custom-form').focus();
    await page.keyboard.type('Syr');
    await expect(page.getByTestId('custom-form')).toHaveValue('syrup');
    found.push(...(await axeSerious(page, 'custom-select')));
    await page.getByTestId('row-omeprazole-cap').click();
    await page.getByTestId('escalate').click();
    await decide(page, 'salbutamol-inhaler', 'option-choose-gp');
    found.push(...(await axeSerious(page, 'escalated-and-decided')));
    await page.getByTestId('view-markers').click();
    found.push(...(await axeSerious(page, 'markers')));
    expect(found).toEqual([]);
  });
}

// ---------------------------------------------------------------- screenshots of every new state

const SIZES = [
  [1440, 900],
  [1024, 768],
  [390, 844],
] as const;

for (const theme of ['light', 'dark'] as const) {
  for (const [w, h] of SIZES) {
    // Validates: route-form-compare 6.1, 6.2, 6.3
    test(`screens: route-form states at ${w}x${h} in ${theme}`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width: w, height: h });
      await page.emulateMedia({ colorScheme: theme });
      const wide = w >= 1440;
      const shot = async (state: string) => {
        // no leftover hover background in the capture
        await page.mouse.move(0, 0);
        await page.screenshot({ path: `e2e/__screens__/route-form-${state}-${w}-${theme}.png`, fullPage: wide });
      };
      const closeSheet = async () => {
        if (!wide && (await page.getByRole('dialog').count())) {
          await page.keyboard.press('Escape');
          await expect(page.getByRole('dialog')).toHaveCount(0);
        }
      };

      await openRouteForm(page);
      // FORM conflict (also shows "Not stated" for the pharmacy)
      await page.getByTestId('row-amoxicillin-cap').click();
      await expect(page.getByTestId('strip')).toHaveAttribute('data-conflict', 'amoxicillin-cap::FORM');
      await shot('form-conflict');
      await closeSheet();
      // ROUTE conflict
      await page.getByTestId('row-salbutamol-inhaler').click();
      await expect(page.getByTestId('strip')).toHaveAttribute('data-conflict', 'salbutamol-inhaler::ROUTE');
      await shot('route-conflict');
      await closeSheet();
      // Not stated: omeprazole ROUTE, GP states no route
      await page.getByTestId('row-omeprazole-cap').click();
      await expect(page.getByTestId('claim-gp')).toContainText('Not stated');
      await shot('not-stated');
      // custom select reached and used by keyboard. A native select's open list is drawn by the browser outside the
      // page, so no screenshot can show it; the capture shows the focused select with the placeholder, then a word.
      await page.getByTestId('option-custom').focus();
      await page.keyboard.press('Space');
      await page.keyboard.press('Tab');
      await expect(page.getByTestId('custom-route')).toBeFocused();
      await expect(page.getByTestId('custom-route')).toHaveValue('');
      await page.screenshot({ path: `e2e/__screens__/route-form-select-focused-${w}-${theme}.png` });
      await page.keyboard.type('Subc');
      await expect(page.getByTestId('custom-route')).toHaveValue('subcutaneous');
      await page.screenshot({ path: `e2e/__screens__/route-form-select-picked-${w}-${theme}.png` });
      // escalated
      await page.getByTestId('escalate').click();
      await expect(page.getByTestId('row-omeprazole-cap')).toHaveAttribute('data-state', 'escalated');
      await closeSheet();
      await page.getByTestId('row-omeprazole-cap').click();
      await expect(page.getByTestId('waiting')).toBeVisible();
      await shot('escalated');
      await closeSheet();
      // decided: amoxicillin capsule from the hospital
      await decide(page, 'amoxicillin-cap', 'option-choose-hospital');
      await expect(page.getByTestId('row-amoxicillin-cap')).toHaveAttribute('data-state', 'resolved');
      await closeSheet();
      await page.getByTestId('row-amoxicillin-cap').scrollIntoViewIfNeeded();
      // let the 360 ms seam-close animation finish before the capture
      await page.waitForTimeout(600);
      await shot('decided');
      // markers
      await page.getByTestId('view-markers').click();
      await expect(page.getByTestId('markers')).toBeVisible();
      await expect(page.getByTestId('view-markers')).toHaveAttribute('data-state', 'on');
      await shot('markers');
      await page.getByTestId('view-chart').click();
      // sign off, change a form and a route, sign off again, then History
      await page.getByTestId('role-pharmacist').click();
      await decide(page, 'omeprazole-cap', 'option-choose-hospital');
      await closeSheet();
      await decide(page, 'paracetamol-tab', 'option-include');
      await closeSheet();
      await page.getByTestId('row-paracetamol-tab').click();
      await page.getByTestId('strip-tab-FORM').click();
      await page.getByTestId('option-choose-hospital').click();
      await page.getByTestId('reason-select').selectOption('CLINICAL_JUDGEMENT');
      await page.getByTestId('apply').click();
      await closeSheet();
      await decide(page, 'salbutamol-inhaler', 'option-choose-gp');
      await closeSheet();
      await expect(page.getByTestId('counter-open')).toHaveText('0 to decide');
      // sign-off screen: everything decided, message written
      await page.getByTestId('commit-message').fill('Reconcile forms and routes');
      await page.getByTestId('commit-panel').scrollIntoViewIfNeeded();
      await page.mouse.move(0, 0);
      // let the last 360 ms seam-close animation finish
      await page.waitForTimeout(600);
      await page.screenshot({ path: `e2e/__screens__/route-form-signoff-ready-${w}-${theme}.png`, fullPage: true });
      // narrow: a full-page capture stretches the viewport and so misplaces the sticky bars; also capture what a
      // phone shows, with the Reconciled list in view behind the sticky bars
      const viewportShot = async (name: string, testId: string) => {
        if (w !== 390) return;
        await page.getByTestId(testId).evaluate((el) => el.scrollIntoView({ block: 'start' }));
        await page.screenshot({ path: `e2e/__screens__/route-form-${name}-390-viewport-${theme}.png` });
      };
      await viewportShot('signoff-ready', 'merged-list');
      await page.getByTestId('sign-off').click();
      await expect(page.getByTestId('commit-success')).toBeVisible();
      await page.mouse.move(0, 0);
      await page.screenshot({ path: `e2e/__screens__/route-form-signed-off-${w}-${theme}.png`, fullPage: true });
      await viewportShot('signed-off', 'merged-list');
      await decide(page, 'amoxicillin-cap', 'option-choose-gp', 'VERIFIED_WITH_PRESCRIBER');
      await closeSheet();
      await decide(page, 'omeprazole-cap', 'option-choose-gp', 'VERIFIED_WITH_PRESCRIBER');
      await closeSheet();
      await signOff(page, 'Correct amoxicillin form and omeprazole route');
      await page.getByTestId('history-link').click();
      await expect(page.getByTestId('diff-changed-amoxicillin-cap-form')).toBeVisible();
      await page.screenshot({ path: `e2e/__screens__/route-form-history-diff-${w}-${theme}.png`, fullPage: true });
      // History List tab with "Last changed"
      await page.getByTestId('tab-list').click();
      await expect(page.getByTestId('tab-list')).toHaveAttribute('data-state', 'active');
      await page.getByTestId('toggle-last-changed').click();
      await expect(page.getByTestId('blame-amoxicillin-cap')).toBeVisible();
      await page.mouse.move(0, 0);
      await page.screenshot({ path: `e2e/__screens__/route-form-history-list-${w}-${theme}.png`, fullPage: true });
      await viewportShot('history-list', 'commit-list');
      // History Decisions tab
      await page.getByTestId('tab-decisions').click();
      await expect(page.getByTestId('decision-amoxicillin-cap::FORM')).toBeVisible();
      await expect(page.getByTestId('tab-list')).toHaveAttribute('data-state', 'inactive');
      await page.mouse.move(0, 0);
      await page.screenshot({ path: `e2e/__screens__/route-form-history-decisions-${w}-${theme}.png`, fullPage: true });
    });
  }
}
