/**
 * Toggle groups (filter, view, role), buttons, menu items and tabs change state instantly: no transition, with or
 * without reduced motion. docs/DESIGN_SYSTEM.md "Motion": only the seam animates (plus the state crossfade and the drawer).
 * Validates: review-ui 5.3, 5.6, 15.4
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

/**
 * Every element on the page whose computed transition has a non-zero duration, except the seam line
 * (the one orchestrated motion, docs/DESIGN_SYSTEM.md "Motion"), unless `includeSeam`.
 */
async function transitioned(page: Page, includeSeam: boolean) {
  return page.evaluate((withSeam) => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll('*'))) {
      if (!withSeam && el.matches('.seam line')) continue;
      const cs = getComputedStyle(el);
      if (cs.transitionDuration.split(',').every((d) => parseFloat(d) === 0)) continue;
      const name = el.getAttribute('data-testid') ?? el.getAttribute('role') ?? el.tagName.toLowerCase();
      out.push(`${name}: ${cs.transitionProperty} ${cs.transitionDuration}`);
    }
    return out;
  }, includeSeam);
}

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  // Validates: review-ui 5.3, 5.6, 15.4, project-bootstrap 3.8
  test(`buttons, menu items and tabs have no transition; only the seam may (reduced motion: ${reducedMotion})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion });
    await page.goto('./');
    // with reduced motion even the seam changes at once (review-ui 5.3)
    const withSeam = reducedMotion === 'reduce';
    expect(await transitioned(page, withSeam)).toEqual([]);
    await page.getByTestId('scenario-open-hero').click();
    await expect(page.getByTestId('counter-open')).toHaveText('6 to decide');
    expect(await page.locator('button').count()).toBeGreaterThanOrEqual(10);
    expect(await transitioned(page, withSeam)).toEqual([]);
    // the theme menu (radio items) and the export menu (items), open
    await page.getByTestId('theme-menu').click();
    await expect(page.getByTestId('theme-dark')).toBeVisible();
    expect(await transitioned(page, withSeam)).toEqual([]);
    await page.keyboard.press('Escape');
    await page.getByTestId('export-menu').click();
    await expect(page.getByTestId('export-case')).toBeVisible();
    expect(await transitioned(page, withSeam)).toEqual([]);
    await page.keyboard.press('Escape');
    // History: the Changes, List and Decisions tabs and the copy buttons
    await page.getByTestId('nav-history').click();
    await expect(page.getByTestId('tab-list')).toBeVisible();
    await page.getByTestId('tab-list').click();
    await expect(page.getByTestId('tab-list')).toHaveAttribute('data-state', 'active');
    expect(await transitioned(page, withSeam)).toEqual([]);
  });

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
