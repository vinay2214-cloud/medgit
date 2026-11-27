/**
 * At 390 px the synthetic-data notice ("Synthetic data. Not for clinical use.") stays in view on every screen,
 * wherever the page is scrolled and while the decision sheet is open.
 * Product decision by the human (product rule 5: every screen shows the notice). The requirements say the shell
 * shows the notice (project-bootstrap 3.5); they do not say it stays in view while scrolling.
 * Validates: project-bootstrap 3.5
 */
import { expect, test, type Page } from '@playwright/test';

const NOTICE = 'Synthetic data. Not for clinical use.';
const W = 390;
const H = 844;

/** The footer notice is inside the viewport and is the topmost element at its centre (not covered). */
async function noticeInView(page: Page, where: string) {
  const notice = page.locator('footer').getByText(NOTICE, { exact: true });
  await expect(notice, where).toBeVisible();
  const box = await notice.boundingBox();
  expect(box, where).not.toBeNull();
  if (!box) return;
  expect({ where, top: box.y >= 0, bottom: box.y + box.height <= H }).toEqual({ where, top: true, bottom: true });
  // the element at the notice's centre must be inside the footer; otherwise name what covers it
  const covering = await page.evaluate(([x, y]) => {
    // a modal sheet sets pointer-events: none on the body, and hit testing skips such elements;
    // turn them on for the footer during the probe so the result follows the paint order only
    const footer = document.querySelector('footer');
    const before = footer?.style.pointerEvents ?? '';
    if (footer) footer.style.pointerEvents = 'auto';
    const el = document.elementFromPoint(x ?? 0, y ?? 0);
    if (footer) footer.style.pointerEvents = before;
    if (el?.closest('footer')) return null;
    return el ? `${el.tagName.toLowerCase()}.${String(el.getAttribute('class') ?? '').slice(0, 80)}` : 'nothing';
  }, [box.x + box.width / 2, box.y + box.height / 2]);
  expect({ where, covering }).toEqual({ where, covering: null });
}

async function atScroll(page: Page, fraction: number) {
  await page.evaluate((f) => window.scrollTo(0, (document.documentElement.scrollHeight - window.innerHeight) * f), fraction);
}

for (const theme of ['light', 'dark'] as const) {
  test(`the synthetic-data notice stays in view at ${W}px on Start, Reconcile and History (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: W, height: H });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.goto('./');
    await noticeInView(page, 'start, top');
    await page.getByTestId('scenario-open-hero').click();
    await expect(page.getByTestId('counter-open')).toHaveText('6 to decide');
    // the Reconcile page is several screens tall at this width
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(2 * H);
    for (const f of [0, 0.25, 0.5, 0.75, 1]) {
      await atScroll(page, f);
      await noticeInView(page, `reconcile, scrolled ${f}`);
    }
    // with the decision sheet open
    await atScroll(page, 0);
    await page.getByTestId('row-metformin-tab').click();
    await expect(page.getByTestId('strip')).toBeVisible();
    await noticeInView(page, 'reconcile, sheet open');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('strip')).toHaveCount(0);
    // History (Hero has two prior commits)
    await page.getByTestId('nav-history').click();
    await expect(page.getByTestId('chain-status')).toBeVisible();
    for (const f of [0, 0.5, 1]) {
      await atScroll(page, f);
      await noticeInView(page, `history, scrolled ${f}`);
    }
    // nothing scrolls sideways
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(W);
  });
}
