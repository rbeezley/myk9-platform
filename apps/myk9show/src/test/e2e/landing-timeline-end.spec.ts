import { expect, test } from '@playwright/test';
for (const viewport of [
  { width: 375, height: 812 },
  { width: 1280, height: 900 },
]) {
  test(
    'the tour ends at Results and flows directly into roles at ' + viewport.width,
    async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto('/');
      await page
        .locator('#tour')
        .evaluate(el => el.scrollIntoView({ block: 'end', behavior: 'instant' }));
      if (viewport.width === 375) {
        await expect(page.locator('.chapter h2')).toHaveText('Set the date.');
        await page.getByRole('button', { name: 'Chapter 7 Results' }).click();
      }
      await expect(page.locator('.chapter h2')).toHaveText('Time for ribbons.');
      await page.mouse.wheel(0, 300);
      await expect(page.locator('#roles h2')).toBeInViewport();
      await expect(page.locator('.rail')).toBeInViewport();
    }
  );
}
