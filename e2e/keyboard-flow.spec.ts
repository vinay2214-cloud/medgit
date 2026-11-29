/**
 * Keyboard only, Start to sign-off, on the Hero scenario at 1440 x 900: no mouse click, no fill. Every step of
 * data/scenarios/hero.json demoScript is decided with Tab, arrow keys, typing, Space and Enter, and each outcome is
 * read from the polite live region. Also: the focus order follows the visual order (UX_SPEC 9: header, summary,
 * chart, strip, merged list, commit) with a visible 2 px ring on every stop, the blocked Sign off is focusable and
 * described by its reason, and a clinician on the escalated difference hears that it waits for a pharmacist.
 * Strings typed by hand from the copy deck (docs/UX_SPEC.md 8).
 * Validates: submission-polish 2.1, 2.2, 2.3, 2.4, 2.5
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import hero from '../data/scenarios/hero.json' with { type: 'json' };

const REASON: Record<string, string> = {
  VERIFIED_WITH_PRESCRIBER: 'Verified with prescriber',
  CONFIRMED_WITH_PATIENT: 'Confirmed with patient',
  PER_DISPENSING_RECORD: 'Per dispensing record',
  PER_DISCHARGE_SUMMARY: 'Per discharge summary',
  CLINICAL_JUDGEMENT: 'Clinical judgement',
};
const KIND: Record<string, string> = { OMISSION: 'Not on every list', DOSE: 'Dose', FREQUENCY: 'Frequency', STATUS: 'Status' };

const live = (page: Page) => page.locator('[role="status"][aria-live="polite"]');
const isFocused = (l: Locator) => l.evaluate((el) => el === document.activeElement);

/** Tab until the target has focus: forward if it comes later in the document than the focused element, else Shift+Tab. */
async function tabTo(page: Page, target: Locator, max = 40) {
  const back = await target.evaluate((el) => {
    const a = document.activeElement;
    return !!a && a !== document.body && a !== el && (a.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING) !== 0;
  });
  for (let i = 0; i < max; i++) {
    if (await isFocused(target)) return;
    await page.keyboard.press(back ? 'Shift+Tab' : 'Tab');
  }
  await expect(target).toBeFocused();
}

/** A held key, as a person presses it: Radix radio groups check the item on a held arrow key, not an instant one. */
async function holdKey(page: Page, key: string) {
  await page.keyboard.down(key);
  await page.waitForTimeout(50);
  await page.keyboard.up(key);
}

/** Move along a roving group with a key until the target has focus. */
async function arrowTo(page: Page, target: Locator, key: string, max = 12) {
  for (let i = 0; i < max; i++) {
    if (await isFocused(target)) return;
    await holdKey(page, key);
  }
  await expect(target).toBeFocused();
}

async function setRole(page: Page, role: string) {
  if ((await page.getByTestId(`role-${role}`).getAttribute('data-state')) === 'on') return;
  const other = role === 'pharmacist' ? 'clinician' : 'pharmacist';
  await tabTo(page, page.getByTestId(`role-${other}`), 60);
  await arrowTo(page, page.getByTestId(`role-${role}`), role === 'pharmacist' ? 'ArrowRight' : 'ArrowLeft');
  await page.keyboard.press('Space');
  await expect(page.getByTestId(`role-${role}`)).toHaveAttribute('data-state', 'on');
  await expect(live(page)).toHaveText(`Role: ${role === 'pharmacist' ? 'Pharmacist' : 'Clinician'}`);
}

/** Focus the chart (one tab stop) and move to the row with the arrow keys, then select it with Enter. */
async function openRow(page: Page, drugKey: string) {
  const row = page.getByTestId(`row-${drugKey}`);
  const tabStop = page.locator('[role="row"][tabindex="0"]');
  await tabTo(page, tabStop, 60);
  const rows = await page.locator('[role="row"][data-testid^="row-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  const from = rows.indexOf(await tabStop.getAttribute('data-testid'));
  const to = rows.indexOf(`row-${drugKey}`);
  await arrowTo(page, row, to > from ? 'ArrowDown' : 'ArrowUp');
  await page.keyboard.press('Enter');
}

/** Each focus stop from the skip link to the end of the page: its region, its name, and whether its ring shows. */
async function walk(page: Page) {
  const skip = page.getByRole('link', { name: 'Skip to main content' });
  await tabTo(page, skip, 80);
  const stops: { region: string; id: string; ring: boolean }[] = [];
  for (let i = 0; i < 80; i++) {
    const s = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const region = el.closest('[data-testid="commit-panel"]')
        ? 'commit'
        : el.closest('[data-testid="merged-list"]')
          ? 'merged'
          : el.closest('[data-testid="strip"]')
            ? 'strip'
            : el.closest('[data-testid="chart"]')
              ? 'chart'
              : el.closest('main')
                ? 'summary'
                : el.closest('header')
                  ? 'header'
                  : el.closest('footer')
                    ? 'footer'
                    : 'skip';
      const cs = getComputedStyle(el);
      return {
        region,
        id: el.getAttribute('data-testid') ?? el.getAttribute('aria-label') ?? el.tagName.toLowerCase(),
        ring: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2,
      };
    });
    if (!s) break;
    stops.push(s);
    await page.keyboard.press('Tab');
  }
  return stops;
}

test.use({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });

// Validates: submission-polish 2.1, 2.2, 2.3, 2.4, 2.5
test('keyboard only: open Hero, decide all six differences, sign off and reach the history', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text());
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./');

  // Start: focus is on Hero's Open button (review-ui 1.5); Enter opens it
  await expect(page.getByTestId('scenario-open-hero')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/reconcile$/);
  await expect(live(page)).toHaveText(`${hero.title} opened. 6 to decide.`);

  // no positive tabindex anywhere, and the stops run header, summary, chart, strip, commit, each with a ring
  expect(await page.locator('[tabindex]').evaluateAll((els) => els.filter((e) => Number(e.getAttribute('tabindex')) > 0).length)).toBe(0);
  const stops = await walk(page);
  expect(stops.filter((s) => !s.ring)).toEqual([]);
  const regions = stops.map((s) => s.region).filter((r, i, all) => r !== all[i - 1]);
  expect(regions).toEqual(['skip', 'header', 'summary', 'chart', 'strip', 'commit']);
  // the chart is one tab stop (roving tabindex), named "<medicine>. <kind>. <state>." (review-ui 4.7, 4.8)
  expect(stops.filter((s) => s.region === 'chart')).toHaveLength(1);
  await expect(page.locator('[role="row"][tabindex="0"]')).toHaveAccessibleName('Amlodipine tablet. Dose conflict. To decide.');

  // blocked sign-off: focusable, aria-disabled, described by the reason; Enter is refused with the deck error
  const signOff = page.getByTestId('sign-off');
  await tabTo(page, signOff, 60);
  await expect(signOff).toHaveAttribute('aria-disabled', 'true');
  await expect(signOff).toHaveAccessibleDescription('Resolve 6 more differences to sign off.');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('commit-panel').getByRole('alert')).toHaveText('Decide every difference before signing off.');
  await expect(page.getByTestId('commit-success')).toHaveCount(0);

  for (const [i, step] of hero.demoScript.entries()) {
    const drugKey = step.conflictId.slice(0, step.conflictId.lastIndexOf('::'));
    const kind = step.conflictId.slice(step.conflictId.lastIndexOf('::') + 2);
    const name = (await page.getByTestId(`row-${drugKey}`).locator('[role="gridcell"]').first().innerText()).trim();

    // after the escalation, a clinician who opens amlodipine hears that it waits for a pharmacist
    if (i === 2) {
      await setRole(page, 'clinician');
      await openRow(page, drugKey);
      await expect(page.getByTestId('strip')).toHaveAttribute('data-conflict', step.conflictId);
      await expect(live(page)).toHaveText('Waiting for a pharmacist.');
      await expect(page.getByTestId('row-amlodipine-tab')).toHaveAccessibleName('Amlodipine tablet. Dose conflict. With pharmacist.');
    }

    await setRole(page, step.role);
    await openRow(page, drugKey);
    const strip = page.getByTestId('strip');
    await expect(strip).toHaveAttribute('data-conflict', step.conflictId);
    await expect(page.getByTestId(`row-${drugKey}`)).toHaveAccessibleName(new RegExp(`^${name}\\. ${kind === 'OMISSION' ? 'Not on every list' : `${KIND[kind]} conflict`}\\. `));

    const d = step.decision as { type: string; source?: string };
    if (d.type !== 'escalate') {
      // Tab from the row enters the strip's radio group; arrow keys move to the option and check it
      const option = strip.getByTestId(d.type === 'choose' ? `option-choose-${d.source}` : `option-${d.type}`);
      await page.keyboard.press('Tab');
      await expect(strip.getByRole('radiogroup').locator(':focus')).toHaveCount(1);
      await arrowTo(page, option, 'ArrowDown');
      await page.keyboard.press('Space');
      await expect(option).toHaveAttribute('data-state', 'checked');
      await tabTo(page, strip.getByTestId('reason-select'), 6);
      await page.keyboard.type(REASON[step.reasonCode] ?? 'missing');
      await expect(strip.getByTestId('reason-select')).toHaveValue(step.reasonCode);
    }
    if (step.note) {
      await tabTo(page, strip.getByTestId('note-input'), 6);
      await page.keyboard.type(step.note);
    }
    await tabTo(page, strip.getByTestId(d.type === 'escalate' ? 'escalate' : 'apply'), 6);
    await page.keyboard.press('Enter');

    // "to decide" counts open differences only, so the escalation and the pharmacist's decision both leave 4
    const n = [5, 4, 4, 3, 2, 1, 0][i];
    await expect(page.getByTestId('counter-open')).toHaveText(`${n} to decide`);
    await expect(live(page)).toHaveText(
      d.type === 'escalate' ? `${name}: escalated to a pharmacist. ${n} to decide.` : `${name}: ${KIND[kind]} decided. ${n} to decide.`,
    );
    await expect(page.getByTestId('strip-error')).toHaveCount(0);
  }

  await expect(page.getByTestId('counter-open')).toHaveText('0 to decide');
  await expect(page.getByTestId('counter-escalated')).toHaveText('0 escalated');

  // sign off as the demo commit's author; after the last decision focus is on the message field (review-ui 6.5)
  await setRole(page, hero.demoCommit.author.role);
  await tabTo(page, page.getByTestId('commit-message'), 60);
  await page.keyboard.type(hero.demoCommit.message);
  await tabTo(page, signOff, 4);
  await expect(signOff).not.toHaveAttribute('aria-disabled', /.*/);
  await page.keyboard.press('Enter');
  const id = (await page.getByTestId('commit-id').innerText()).trim();
  expect(id).toMatch(/^[0-9a-f]{7}$/);
  await expect(live(page)).toHaveText(`Signed off. Commit ${id}.`);
  await expect(page.getByTestId('history-link')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/history$/);
  await expect(page.getByTestId('chain-status')).toHaveText('Chain verified');
  await expect(page.locator('[data-testid^="log-item-"]')).toHaveCount(3);
  expect(errors).toEqual([]);
});
