/**
 * Included-mode assertions (MYK9-2598). While `platform_settings.premium_included`
 * is on, every account has exhibitor Premium: no lock, no upgrade prompt, and the
 * paid surfaces hand off to existing pages. The switch is one row for the whole
 * database, so no spec sets it off and no browser spec covers paid mode; paid
 * mode keeps its unit and SQL tests (docs/plan-premium-free-at-launch.md, shape A).
 */
import { expect, type Page } from '@playwright/test';

/** `/pricing-page` sends every visitor, signed in or out, to the existing `/fees` page. */
export async function expectPricingHandsOffToFees(page: Page) {
  await page.goto('/pricing-page');
  await expect(page).toHaveURL(/\/fees(?:[?#]|$)/, { timeout: 20000 });
  await expect(page.getByRole('heading', { name: 'How our fees work' })).toBeVisible({
    timeout: 20000,
  });
  await expect(page.getByRole('button', { name: 'Subscribe Now' })).toHaveCount(0);
}

/** `/subscription` sends an account with no paid subscription to `/account`. */
export async function expectSubscriptionHandsOffToAccount(page: Page) {
  await page.goto('/subscription');
  await expect(page).toHaveURL(/\/account(?:[/?#]|$)/, { timeout: 20000 });
}

/**
 * Positive unlocked evidence on Career > Title Progress: the real section's own
 * action is reachable. BlurGate children are `aria-hidden`, so a role query only
 * finds "Log Result" when the section is genuinely unlocked. Missing-lock checks
 * alone pass on a page that never rendered the capability at all.
 */
export async function expectTitleProgressUnlocked(page: Page) {
  await expect(page.getByRole('button', { name: 'Log Result' })).toBeVisible({ timeout: 20000 });
  await expectNoPremiumLock(page);
}

/**
 * No Premium lock anywhere on the current page: no BlurGate chrome, no upgrade
 * prompt, no read-only records notice.
 */
export async function expectNoPremiumLock(page: Page) {
  await expect(page.getByText('Premium Feature')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Upgrade to Premium/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Upgrade to unlock/i })).toHaveCount(0);
  await expect(page.getByText(/Upgrade to add or edit records/i)).toHaveCount(0);
}
