/**
 * Included-mode assertions (MYK9-2598). While `platform_settings.premium_included`
 * is on, every account has exhibitor Premium: no lock, no upgrade prompt, and the
 * paid surfaces hand off to existing pages. The switch is one row for the whole
 * database, so no spec sets it off and no browser spec covers paid mode; paid
 * mode keeps its unit and SQL tests (docs/plan-premium-free-at-launch.md, shape A).
 * `/subscription` never redirects; it renders and says so itself.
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

/**
 * `/subscription` stays on `/subscription` and, for an account with no paid
 * subscription, settles on its included (or granted) state with no paid
 * promotion and no billing controls. Asserts the settled content, not the URL.
 */
export async function expectSubscriptionSettledIncluded(
  page: Page,
  options: { granted?: boolean } = {}
) {
  // The page can only say "included" truthfully once the account's own answer
  // (get_own_entitlement_context) has come back, so wait for that response first.
  const accountAnswer = page.waitForResponse(
    response => response.url().includes('get_own_entitlement_context') && response.ok(),
    { timeout: 20000 }
  );
  await page.goto('/subscription');
  await accountAnswer;
  await expect(page.getByRole('heading', { name: 'Subscription Management' })).toBeVisible({
    timeout: 20000,
  });
  if (options.granted) {
    // A complimentary grant outranks the switch and says so; it is not billed.
    await expect(page.getByText('Complimentary Premium').first()).toBeVisible({ timeout: 20000 });
  } else {
    await expect(page.getByText('Premium is included with your account.')).toBeVisible({
      timeout: 20000,
    });
  }
  await expectNoPaidPromotion(page);
}

/** `/account` lists its sections without "Plan & billing" while Premium is included. */
export async function expectAccountHidesPlanBilling(page: Page) {
  await page.goto('/account');
  await expect(page.getByRole('navigation', { name: 'Account sections' }).first()).toBeVisible({
    timeout: 20000,
  });
  await expect(page.getByText('Plan & billing')).toHaveCount(0);
}

/** No plan promotion and no billing controls on the current page. */
export async function expectNoPaidPromotion(page: Page) {
  await expect(
    page.getByRole('button', { name: /View Plans|View plans to resubscribe/i })
  ).toHaveCount(0);
  await expect(page.getByText('Monthly or annual plans with easy cancellation')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: /manage subscription|manage billing|customer portal/i })
  ).toHaveCount(0);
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
