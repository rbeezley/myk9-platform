/**
 * Dog workspace responsive/navigation regression (MYK9-74, task 3.9).
 *
 * Signs in as the canonical demo exhibitor and walks the consolidated Dog
 * Details workspace (Overview / Shows / Titles / Records) at the four audited
 * viewport classes in light and dark modes, asserting: section nav visible
 * and operable, no horizontal overflow, aria-selected tracking, legacy tab
 * deep links resolving, and Premium views open with no lock (Premium is
 * included for every account while `platform_settings.premium_included` is on,
 * MYK9-2598). Set EVIDENCE_DIR to also capture the screenshot matrix.
 */
import { test, expect, type Page } from '@playwright/test';
import { expectNoPremiumLock, expectTitleProgressUnlocked } from './helpers/premiumIncluded';
import { signInAsTestUser } from './helpers/testUsers';
import { expectNoHorizontalOverflow } from './helpers/horizontalOverflow';
import { installBrowserDiagnostics } from './shared/browserDiagnostics';

const SHOTS = process.env.EVIDENCE_DIR ?? 'evidence-slice2';

const VIEWPORTS = [
  { name: 'phone-390x844', width: 390, height: 844 },
  { name: 'tablet-portrait-834x1112', width: 834, height: 1112 },
  { name: 'tablet-landscape-1112x834', width: 1112, height: 834 },
  { name: 'desktop-1280x800', width: 1280, height: 800 },
] as const;

// The secondary nav renders as a tablist (wide containers) or a labeled
// select/combobox (narrow) — accept either shape.
function recordsNavOrSelect(page: Page) {
  return page
    .getByRole('tablist', { name: 'Records view' })
    .or(page.getByLabel('Records view'))
    .first();
}

async function openFirstOwnedDog(page: Page): Promise<void> {
  // From 1024px the list is compact: one <a> per dog in `ul[aria-label="Dogs"]`. Below that a
  // dog card's name is a real <Link> INSIDE an h3 (BrowseCard renders `<h3><Link to={href}>`).
  // Accept either so a markup flip fails loudly on the assertion rather than silently here
  // (MYK9-271).
  const dogLink = page.locator('ul[aria-label="Dogs"] a, h3 a[href^="/dogs/"]').first();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await page.goto('/dogs', { waitUntil: 'load' });
    try {
      await dogLink.waitFor({ state: 'visible', timeout: 20000 });
      break;
    } catch {
      if (attempt === 2) throw new Error('Dog list never rendered a dog card link');
    }
  }
  await dogLink.click();
  await expect(page.getByRole('heading', { level: 1 }).last()).toBeVisible({ timeout: 20000 });
}

test.describe('Slice 2 dog workspace evidence (demo exhibitor)', () => {
  // MYK9-1114: the same "Failed to load component" hit this spec in pass 1 of a nightly run.
  installBrowserDiagnostics(test);

  test('captures viewport/theme matrix and navigation contracts', async ({ page }) => {
    test.setTimeout(300000);
    await signInAsTestUser(page, 'DEMO_EXHIBITOR');
    await openFirstOwnedDog(page);
    const dogUrl = new URL(page.url());
    const dogPath = dogUrl.pathname;

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      for (const theme of ['light', 'dark'] as const) {
        // The header toggle flips the theme class trio; force via localStorage
        // + reload to make the state deterministic per iteration.
        await page.evaluate(t => localStorage.setItem('theme', t), theme);
        await page.goto(dogPath);
        await expect(page.getByRole('heading', { level: 1 }).last()).toBeVisible();

        // Top-level nav present and unclipped.
        const sectionNav = page.getByRole('tablist', { name: 'Dog details section' });
        await expect(sectionNav).toBeVisible();
        await expectNoHorizontalOverflow(page, `${vp.name}/${theme}/overview`);
        await page.screenshot({
          path: `${SHOTS}/${vp.name}-${theme}-overview.png`,
          fullPage: false,
        });

        // Shows and Titles.
        // Sections lazy-load: wait for the section's own content (its chunk)
        // before shooting, or the screenshot races the transition and captures
        // the previous section's still-visible UI.
        // Each marker is drawn by the lazy section itself, never the card heading.
        for (const [tab, loaded] of [
          ['Shows', page.getByText(/entr(y|ies) upcoming|No Upcoming Shows/).first()],
          ['Titles', page.getByRole('button', { name: 'Log Result' })],
        ] as const) {
          await sectionNav.getByRole('tab', { name: tab }).click();
          await expect(page).toHaveURL(new RegExp(`section=${tab.toLowerCase()}`));
          await expect(loaded).toBeVisible({ timeout: 15000 });
          await expect(sectionNav.getByRole('tab', { name: tab })).toHaveAttribute(
            'aria-selected',
            'true'
          );
          await expectNoHorizontalOverflow(page, `${vp.name}/${theme}/${tab}`);
          await page.screenshot({
            path: `${SHOTS}/${vp.name}-${theme}-${tab.toLowerCase()}.png`,
          });
        }

        // Records — grouped treatment.
        await sectionNav.getByRole('tab', { name: 'Records' }).click();
        await expect(page).toHaveURL(/section=records/);
        await expect(recordsNavOrSelect(page)).toBeVisible({ timeout: 15000 });
        await expect(sectionNav.getByRole('tab', { name: 'Records' })).toHaveAttribute(
          'aria-selected',
          'true'
        );
        await expectNoHorizontalOverflow(page, `${vp.name}/${theme}/records`);
        await page.screenshot({ path: `${SHOTS}/${vp.name}-${theme}-records.png` });
      }
    }

    // Legacy deep links resolve to the mapped section/view (light, desktop):
    // assert the SELECTED top-level tab and the rendered secondary view, not
    // merely the (unchanged) input URL.
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const [legacy, topTab, secondaryNav] of [
      ['tab=title-progress', 'Titles', null],
      ['section=career', 'Shows', null],
      ['tab=pedigree', 'Records', 'Records view'],
      ['tab=registrations', 'Overview', null],
    ] as const) {
      await page.goto(`${dogPath}?${legacy}`);
      const nav = page.getByRole('tablist', { name: 'Dog details section' });
      await expect(nav).toBeVisible();
      await expect(nav.getByRole('tab', { name: topTab })).toHaveAttribute('aria-selected', 'true');
      if (secondaryNav) {
        await expect(
          page
            .getByRole('tablist', { name: secondaryNav })
            .or(page.getByLabel(secondaryNav))
            .first()
        ).toBeVisible({ timeout: 15000 });
      }
    }
    // Correct secondary view for a specific legacy id, and the included
    // treatment (MYK9-2598): the demo exhibitor has no subscription and no
    // grant, yet Records/Pedigree offers add with no read-only notice and no
    // upgrade prompt, because Premium is included for every account.
    await page.goto(`${dogPath}?tab=pedigree`);
    await expect(
      page.getByRole('button', { name: /^Add (Sire|Dam|Grandsire|Granddam)$/i }).first()
    ).toBeVisible({ timeout: 15000 });
    await expectNoPremiumLock(page);

    // Title Progress is unlocked: its own Log Result action is reachable, with
    // no blur or upgrade prompt.
    await page.goto(`${dogPath}?tab=title-progress`);
    await expectTitleProgressUnlocked(page);
  });
});
