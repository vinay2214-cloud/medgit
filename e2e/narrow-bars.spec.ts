/**
 * Below 768 px: the sign-off panel is a sticky bar at the bottom of the screen wherever the page is scrolled
 * (review-ui 13.3, UX_SPEC 5.6), sitting on the synthetic-data notice bar, and the sticky summary at the top is
 * short: the counters stay in view, the filter and view controls scroll with the page.
 * Validates: review-ui 13.3, 13.4, 8.1, 8.4, 14.6
 */
import { expect, test, type Page } from '@playwright/test';

const W = 390;
const H = 844;

async function box(page: Page, testId: string) {
  const b = await page.getByTestId(testId).boundingBox();
  if (!b) throw new Error(`${testId} has no box`);
  return b;
}

/** The element at the centre of the box is inside the element with this test id (nothing covers it). */
async function onTop(page: Page, testId: string) {
  const b = await box(page, testId);
  return page.evaluate(([x, y, id]) => !!document.elementFromPoint(Number(x), Number(y))?.closest(`[data-testid="${String(id)}"]`), [b.x + b.width / 2, b.y + b.height / 2, testId] as const);
}

for (const theme of ['light', 'dark'] as const) {
  test(`at ${W}px the sign-off bar stays at the bottom and the counters at the top (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: W, height: H });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.goto('./');
    await page.getByTestId('scenario-open-hero').click();
    await expect(page.getByTestId('counter-open')).toHaveText('6 to decide');
    const notice = await box(page, 'notice-bar');

    for (const f of [0, 0.3, 0.6]) {
      await page.evaluate((x) => window.scrollTo(0, (document.documentElement.scrollHeight - window.innerHeight) * x), f);
      const where = `scrolled ${f}`;
      // sign-off bar: in view, on the notice bar, short while differences remain, and not covered
      const bar = await box(page, 'commit-panel');
      expect({ where, bottom: Math.round(bar.y + bar.height) }).toEqual({ where, bottom: Math.round(notice.y) });
      expect({ where, short: bar.height <= 96 }).toEqual({ where, short: true });
      await expect(page.getByTestId('commit-disabled-reason')).toHaveText('Resolve 6 more differences to sign off.');
      await expect(page.getByTestId('sign-off')).toBeInViewport();
      expect({ where, onTop: await onTop(page, 'commit-panel') }).toEqual({ where, onTop: true });
      // summary: the counters are in view at the top and short
      const counters = await box(page, 'summary-sticky');
      if (f > 0) expect({ where, top: Math.round(counters.y) }).toEqual({ where, top: 0 });
      expect({ where, short: counters.height <= 64 }).toEqual({ where, short: true });
      await expect(page.getByTestId('counter-open')).toBeInViewport();
      await expect(page.getByTestId('counter-agreed')).toBeInViewport();
    }
    // the filter and view controls scroll with the page, and still work
    await expect(page.getByTestId('filter-open')).not.toBeInViewport();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByTestId('filter-open').click();
    await expect(page.getByTestId('filter-open')).toHaveAttribute('data-state', 'on');
    await expect(page.getByTestId('counter-open')).toHaveText('6 to decide');
    // nothing scrolls sideways
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(W);
  });
}

test(`at ${W}px, once everything is decided the bar holds the message field and Sign off, and signing off works`, async ({ page }) => {
  await page.setViewportSize({ width: W, height: H });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./');
  await page.getByTestId('scenario-open-clean').click();
  await expect(page.getByTestId('counter-open')).toHaveText('0 to decide');
  await page.evaluate(() => window.scrollTo(0, 0));
  const bar = await box(page, 'commit-panel');
  const notice = await box(page, 'notice-bar');
  expect(Math.round(bar.y + bar.height)).toBe(Math.round(notice.y));
  await expect(page.getByTestId('commit-message')).toBeInViewport();
  await page.getByTestId('commit-message').fill('Signed off on a phone');
  await page.getByTestId('sign-off').click();
  await expect(page.getByTestId('commit-success')).toBeVisible();
  await expect(page.getByTestId('history-link')).toBeInViewport();
  // the link is a 40 px touch target (review-ui 14.6), and the bar stays short and flat after the sign-off
  expect((await box(page, 'history-link')).height).toBeGreaterThanOrEqual(40);
  const after = await box(page, 'commit-panel');
  expect(after.height).toBeLessThanOrEqual(240);
  expect(await page.getByTestId('commit-panel').evaluate((el) => getComputedStyle(el).boxShadow)).toBe('none');
});
