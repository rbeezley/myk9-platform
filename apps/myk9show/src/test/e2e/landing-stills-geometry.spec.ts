import { steps } from '../../components/landing/lifecycle/heartland';
import { expect, test } from '@playwright/test';
for (const viewport of [
  { width: 320, height: 640 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1366, height: 768 },
  { width: 1280, height: 900 },
]) {
  test('every preview fits above its centered control at ' + viewport.width, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await page.locator('#tour').evaluate(el => el.scrollIntoView({ behavior: 'instant' }));
    await page.evaluate(() => document.fonts.ready);
    for (let i = 0; i < steps.length; i++) {
      await page.locator('#chapters button').nth(i).click();
      await expect(page.locator('.stage')).toHaveAttribute('data-scene', steps[i].preview);
      const image = page.locator('.window img');
      await image.evaluate((el: HTMLImageElement) => el.decode());
      const box = await image.boundingBox();
      const control = await page.locator('#openScreen').boundingBox();
      expect(control!.y).toBeGreaterThanOrEqual(box!.y + box!.height);
      expect(Math.abs(control!.x + control!.width / 2 - box!.x - box!.width / 2)).toBeLessThan(2);
      await expect(page.locator('.rail')).toBeInViewport({ ratio: 0.98 });
      await expect(page.locator('.window')).toBeInViewport({ ratio: 0.99 });
      await expect(page.locator('#openScreen')).toBeInViewport({ ratio: 0.99 });
    }
  });
}
