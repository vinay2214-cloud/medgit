/**
 * The decision drawer (768 to 1279 px, right side) and the bottom sheet (below 768 px) carry a 200 ms transition
 * duration, open and closed, the drawer value in docs/DESIGN_SYSTEM.md "Motion". With reduced motion both are 0.
 * The sheet does not animate: it mounts already open and unmounts at once, so nothing uses the 200 ms; it appears
 * and disappears instantly (human decision, 28 Nov 2026). This test pins the duration value only.
 * The closed state is checked by setting data-state="closed" on the open sheet for one read, then putting it back.
 * Validates: review-ui 13.2, 13.3, project-bootstrap 3.8
 */
import { expect, test, type Page } from '@playwright/test';

async function durations(page: Page) {
  return page.getByRole('dialog').evaluate((el) => {
    const open = getComputedStyle(el).transitionDuration;
    const before = el.getAttribute('data-state');
    el.setAttribute('data-state', 'closed');
    const closed = getComputedStyle(el).transitionDuration;
    if (before === null) el.removeAttribute('data-state');
    else el.setAttribute('data-state', before);
    return { state: before, open, closed };
  });
}

for (const [width, height, kind] of [[1024, 768, 'drawer'], [390, 844, 'bottom sheet']] as const) {
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    // Validates: review-ui 13.2, 13.3, project-bootstrap 3.8
    test(`at ${width}px the ${kind} transition duration is ${reducedMotion === 'reduce' ? '0' : '200'} ms, open and closed (reduced motion: ${reducedMotion})`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ reducedMotion });
      await page.goto('./');
      await page.getByTestId('scenario-open-hero').click();
      await page.getByTestId('row-metformin-tab').click();
      await expect(page.getByRole('dialog')).toBeVisible();
      const want = reducedMotion === 'reduce' ? '0s' : '0.2s';
      expect(await durations(page)).toEqual({ state: 'open', open: want, closed: want });
      // Escape closes it and focus goes back to the row (review-ui 13.2)
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.getByTestId('row-metformin-tab')).toBeFocused();
    });
  }
}
