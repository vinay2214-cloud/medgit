/**
 * Toggle groups (filter, view, role) change state instantly: no colour transition, with or without reduced motion.
 * docs/DESIGN_SYSTEM.md "Motion": only the seam animates (plus the state crossfade and the drawer).
 * Validates: review-ui 5.6, 15.4
 */
import { expect, test, type Page } from '@playwright/test';

async function transitions(page: Page) {
  return page.locator('[data-testid^="filter-"], [data-testid^="view-"], [data-testid^="role-"]').evaluateAll((els) =>
    els.map((el) => {
      const cs = getComputedStyle(el);
      return `${el.getAttribute('data-testid')}: ${cs.transitionProperty} ${cs.transitionDuration}`;
    }),
  );
}

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`toggle items have no transition (reduced motion: ${reducedMotion})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion });
    await page.goto('./');
    await page.getByTestId('scenario-open-hero').click();
    const all = await transitions(page);
    expect(all.length).toBeGreaterThanOrEqual(8);
    // a duration of 0s for every transitioned property means the change is instant
    expect(all.filter((t) => !/ 0s(, 0s)*$/.test(t))).toEqual([]);
    // and the state flips at once: the class change is visible in the very next frame
    await page.getByTestId('view-markers').click();
    await expect(page.getByTestId('view-markers')).toHaveAttribute('data-state', 'on');
    const bg = await page.getByTestId('view-markers').evaluate((el) => getComputedStyle(el).backgroundColor);
    const violet = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.backgroundColor = 'var(--violet)';
      document.body.append(probe);
      const c = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return c;
    });
    expect(bg).toBe(violet);
  });
}
