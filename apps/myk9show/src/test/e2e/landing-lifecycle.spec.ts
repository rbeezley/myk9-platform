import { expect, test } from '@playwright/test';
import { expectHeaderFits, expectNoLandingSpills } from './helpers/landingGeometry';

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test.describe('Heartland at ' + viewport.width, () => {
    test.use({ viewport });
    test.beforeEach(async ({ page }) => {
      await page.goto('/');
      await expect(page.locator('.heartland')).toHaveAttribute('data-guest', 'true', {
        timeout: 25000,
      });
      await page.evaluate(() => document.fonts.ready);
    });
    test('guest links, menu, onboarding and responsive header', async ({ page }) => {
      await expectHeaderFits(page);
      await expectNoLandingSpills(page, 'Home');
      const header = page.locator('.l-hdr');
      await expect(header).toBeInViewport();
      await expect(header.getByText('Sign in')).toHaveAttribute('href', '/sign-in');
      if (viewport.width === 390) {
        await header.getByRole('button', { name: 'Menu' }).click();
        await expect(header.getByText('How it works')).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(header.getByRole('button', { name: 'Menu' })).toBeFocused();
        await header.getByRole('button', { name: 'Menu' }).click();
      }
      await expect(header.getByText('Find a show')).toBeVisible();
      await expect(header.getByText('Find a show')).toHaveAttribute('href', '/shows');
      await header.getByText('Pricing').click();
      await expect(page.locator('#pricing')).toBeInViewport();
      await expect(page.getByText('See current fees')).toHaveAttribute('href', '/fees');
      await page.locator('.hero').getByText('Add your club').click();
      await expect(page.locator('#get-started')).toBeInViewport();
      const club = page.locator('#get-started');
      await expect(club.getByText('Sign in', { exact: true })).toHaveAttribute(
        'href',
        '/sign-in?redirectTo=%2F%3Fonboarding%3Dtrue%23get-started'
      );
      await expect(club.getByText('Create account', { exact: true })).toHaveAttribute(
        'href',
        '/sign-up?returnTo=%2F%3Fonboarding%3Dtrue%23get-started'
      );
    });
    test('finishing Enter leaves Schedule and Check in operable without reload', async ({
      page,
    }) => {
      await page.locator('#tour').evaluate(el => el.scrollIntoView({ behavior: 'instant' }));
      const open = page.getByRole('button', { name: 'View full screen' });
      const dialog = page.getByRole('dialog');
      await page.getByRole('button', { name: 'Chapter 2 Enter' }).click();
      await open.click();
      for (const text of [
        'Choose Ziva and Tera',
        'Ziva • Container Advanced',
        'Tera • Exterior Advanced',
        'Review both entries',
        'Checkout • Example fees',
        'Accepted entries',
      ]) {
        await expect(dialog).toHaveAccessibleName(new RegExp(text));
        await dialog.locator('#advance').click();
      }
      await expect(dialog).toHaveCount(0);
      await expect(open).toBeFocused();
      await page.getByRole('button', { name: 'Chapter 3 Prepare' }).click();
      await open.click();
      await expect(dialog).toHaveAccessibleName(/Show Desk • Schedule/);
      const imagePanel = dialog.locator('.big');
      await imagePanel.focus();
      await page.keyboard.press('ArrowRight');
      await expect(imagePanel).toBeFocused();
      await expect(dialog).toHaveAccessibleName(/Container • Running order/);
      await page.keyboard.press('ArrowLeft');
      await expect(dialog).toHaveAccessibleName(/Show Desk • Schedule/);
      await page.keyboard.press('Escape');
      await open.click();
      await dialog.getByText('Zoom in').click();
      await dialog.getByText('Fit screen').click();
      await dialog.getByRole('button', { name: 'Close' }).click();
      await page.getByRole('button', { name: 'Chapter 4 Check in' }).click();
      await open.click();
      await expect(dialog.locator('img')).toHaveAttribute(
        'src',
        '/landing/heartland/views/checked.webp'
      );
      await page.keyboard.press('Escape');
      await page.locator('.window').click();
      await expect(dialog).toHaveAccessibleName(/Ziva checked in/);
      const back = dialog.getByRole('button', { name: 'Back' });
      await back.press('Enter');
      await expect(back).toBeFocused();
      await expect(back).toBeDisabled();
      await expect(dialog).toHaveAccessibleName(/My Shows • Check-in/);
    });
    test('chapter shortcuts retain keyboard focus and role galleries reopen', async ({ page }) => {
      await page.locator('#tour').evaluate(el => el.scrollIntoView({ behavior: 'instant' }));
      await expect(page.locator('#mode')).toHaveCount(0);
      const status = page.locator('#tour').getByRole('status');
      await expect(page.locator('.chapter h2')).not.toHaveAttribute('aria-live');
      await expect(status).toHaveAttribute('aria-live', 'polite');
      await expect(status).toBeEmpty();
      await page.getByRole('button', { name: 'Chapter 2 Enter' }).click();
      await expect(status).toHaveText('Save a spot.');
      const previous = page.getByRole('button', { name: 'Previous chapter' });
      await previous.press('Enter');
      await expect(previous).toBeFocused();
      await expect(previous).toBeDisabled();
      await expect(status).toHaveText('Set the date.');
      await page.getByRole('button', { name: 'Chapter 3 Prepare' }).click();
      await page.getByRole('button', { name: 'Next chapter' }).click();
      await expect(page.locator('.rail')).toBeInViewport({ ratio: 0.98 });
      await expect(page.locator('#chapters [aria-current]')).toHaveAccessibleName(
        'Chapter 4 Check in'
      );
      await expect(status).toHaveText('Two dogs, two runs.');
      if (viewport.width > 1024) {
        await page
          .locator('#tour')
          .evaluate(el => el.scrollIntoView({ block: 'end', behavior: 'instant' }));
        await expect(page.locator('.chapter h2')).toHaveText('Time for ribbons.');
        await expect(status).toBeEmpty();
        await page.getByRole('button', { name: 'Chapter 4 Check in' }).press('Enter');
        await expect(status).toHaveText('Two dogs, two runs.');
      }
      await page.getByText('Skip tour').click();
      for (const [button, caption] of [
        ['Explore Show Desk', 'Add Show wizard'],
        ['Follow an entry', 'Find a show'],
        ['Walk through scoring', 'Exterior • Next up'],
      ]) {
        await page.getByRole('button', { name: button }).click();
        await expect(page.locator('#caption')).toContainText(caption);
        await page.keyboard.press('Escape');
      }
    });
    test('reduced motion uses manual navigation with all seven chapters', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await expect(page.locator('#tour')).toHaveClass('manual');
      await expect(page.locator('#mode')).toHaveCount(0);
      await page.locator('#tour').evaluate(el => el.scrollIntoView({ behavior: 'instant' }));
      await expect(page.locator('.chapter h2')).toHaveText('Set the date.');
      for (let i = 1; i < 7; i++) await page.getByRole('button', { name: 'Next chapter' }).click();
      await expect(page.locator('.chapter h2')).toHaveText('Time for ribbons.');
      await page.getByRole('button', { name: 'Finish tour' }).click();
      await expect(page.locator('#roles')).toBeFocused();
    });
  });
}
test('phone chapter survives address bar changes, rotation and ordinary scrolling', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/');
  const tour = page.locator('#tour');
  await tour.evaluate(el => el.scrollIntoView({ behavior: 'instant' }));
  await page.getByRole('button', { name: 'Chapter 4 Check in' }).click();
  for (const [width, height] of [
    [360, 570],
    [360, 640],
    [844, 390],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(tour.locator('#mode')).toHaveCount(0);
    await expect(tour.locator('[aria-current]')).toHaveAccessibleName('Chapter 4 Check in');
    await expect(tour).toBeInViewport();
    await expect(tour.locator('.window img')).toHaveAttribute('src', /checked.webp$/);
  }
  await page.locator('#roles').evaluate(el => el.scrollIntoView({ behavior: 'instant' }));
  await tour.evaluate(el => el.scrollIntoView({ behavior: 'instant' }));
  await expect(tour.locator('[aria-current]')).toHaveAccessibleName('Chapter 4 Check in');
  await page.getByRole('button', { name: 'Next chapter' }).click();
  await expect(tour.locator('[aria-current]')).toHaveAccessibleName('Chapter 5 Line up');
});

test.describe('touch tablet tour', () => {
  test.use({ hasTouch: true });
  for (const landscape of [false, true]) {
    test(
      'keeps Check in after rotating from ' + (landscape ? 'landscape' : 'portrait'),
      async ({ page }) => {
        const portrait = { width: 820, height: 1180 };
        const wide = { width: 1180, height: 820 };
        await page.setViewportSize(landscape ? wide : portrait);
        await page.goto('/');
        const tour = page.locator('#tour');
        await expect(tour).toHaveClass(/manual/);
        await tour.getByRole('button', { name: 'Chapter 4 Check in' }).click();
        await page.setViewportSize(landscape ? portrait : wide);
        await page.locator('#roles').evaluate(el => el.scrollIntoView({ behavior: 'instant' }));
        await tour.evaluate(el => el.scrollIntoView({ behavior: 'instant' }));
        await expect(tour).toHaveClass(/manual/);
        await expect(tour.locator('[aria-current]')).toHaveAccessibleName('Chapter 4 Check in');
        await expect(tour.locator('.window img')).toHaveAttribute('src', /checked.webp$/);
        await tour.getByRole('button', { name: 'Next chapter' }).click();
        await expect(tour.locator('[aria-current]')).toHaveAccessibleName('Chapter 5 Line up');
      }
    );
  }
});

test('a slow distant chapter keeps the previous photo and the selected crop', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 1000 });
  let release!: () => void;
  const pending = new Promise<void>(resolve => {
    release = resolve;
  });
  let blocked = false;
  await page.route('**/awards*.webp', async route => {
    blocked = true;
    await pending;
    await route.continue();
  });
  await page.goto('/');
  const tour = page.locator('#tour');
  await tour.evaluate(el => el.scrollIntoView({ behavior: 'instant' }));
  const visible = tour.locator('.scene.on');
  await visible.evaluate((image: HTMLImageElement) => image.decode());
  await tour.getByRole('button', { name: 'Chapter 7 Results' }).click();
  try {
    await expect.poll(() => blocked).toBe(true);
    await expect(tour.locator('.chapter h2')).toHaveText('Time for ribbons.');
    await expect(visible).toHaveAttribute('src', /date\.webp$/);
    await expect(visible).toHaveCSS('opacity', '1');
  } finally {
    release();
  }
  await expect(visible).toHaveAttribute('src', /awards\.webp$/);
  await expect(visible).toHaveCSS('object-position', '56% 35%');
  await tour.getByRole('button', { name: 'Chapter 3 Prepare' }).click();
  await expect(visible).toHaveAttribute('src', /desk\.webp$/);
  await expect(visible).toHaveCSS('object-position', '72% 35%');
  await tour.getByRole('button', { name: 'Chapter 4 Check in' }).click();
  await expect(visible).toHaveAttribute('src', /morning\.webp$/);
  await expect(visible).toHaveCSS('object-position', '56% 35%');
  await expect(tour.locator('.scene[src$="/desk.webp"]')).toHaveCSS('object-position', '72% 35%');
});

test('the gallery reopens after a native close without cancel', async ({ page }) => {
  await page.goto('/');
  const open = page.getByRole('button', { name: 'View full screen' });
  await open.click();
  await page.locator('#viewer').evaluate((dialog: HTMLDialogElement) => dialog.close());
  await expect(page.locator('#viewer')).toHaveCount(0);
  await expect(open).toBeFocused();
  await open.click();
  await expect(page.getByRole('dialog')).toBeVisible();
});
