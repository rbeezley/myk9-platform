/**
 * Task 7.3 — exhibitor journey re-walk across the audited viewport classes in
 * both themes.
 *
 * READ-ONLY. Signs in, resizes, looks.
 *
 * FACTORED, not enumerated. The task names 4 viewports x 2 themes x 7
 * entitlement states, but those axes are not independent: entitlement changes
 * copy, not layout, and viewport changes layout, not entitlement. Walking all
 * 56 combinations would re-prove the same two facts 56 times. Instead:
 *
 *   - layout/theme is walked here, live, at every viewport x theme (8 walks);
 *   - entitlement STATE resolution is pinned exhaustively in
 *     features/entitlement/resolveEntitlement.test.ts, which covers free,
 *     paid, founding, complimentary, scheduled, expired, revoked and
 *     superseded against the server's own context shape;
 *   - the live entitlement state the seeded account actually holds is
 *     'included' (MYK9-2598: `platform_settings.premium_included` is on, so
 *     every account has Premium). This walk asserts no Premium lock on the dog
 *     stops; slice5-cross-surface-reconciliation.spec.ts asserts it across
 *     surfaces.
 *
 * What that leaves uncovered in a browser is every paid-mode state, by the
 * owner's decision (plan-premium-free-at-launch.md, shape A). See the note
 * below.
 *
 * Run pinned to its own port; `reuseExistingServer` will otherwise attach to
 * another worktree's dev server on 5173 and walk that branch's markup:
 *
 *   PLAYWRIGHT_BASE_URL=http://127.0.0.1:5199 PLAYWRIGHT_PORT=5199 \
 *     pnpm playwright test src/test/e2e/slice5-journey-matrix.spec.ts \
 *     --project=chromium --workers=1
 *
 * Requires E2E_DEMO_EXHIBITOR_PASSWORD in the env.
 */
import { test, expect, type Page } from '@playwright/test';
import { signInAsTestUser } from './helpers/testUsers';
import { expectNoHorizontalOverflow } from './helpers/horizontalOverflow';
import { expectNoPremiumLock, expectNoPaidPromotion } from './helpers/premiumIncluded';

const EVIDENCE_DIR = process.env.SLICE5_EVIDENCE_DIR ?? 'test-results/slice5-evidence';

const SEED_DOG_ID = 'dededede-0000-0000-0000-000000000041';

/** The four audited viewport classes. */
const VIEWPORTS = [
  { name: 'phone-390', width: 390, height: 844 },
  { name: 'tablet-portrait-834', width: 834, height: 1112 },
  { name: 'tablet-landscape-1112', width: 1112, height: 834 },
  { name: 'desktop-1280', width: 1280, height: 800 },
] as const;

const THEMES = ['light', 'dark'] as const;

/**
 * The journey's stops, including each Records view — Slice 2's consolidation.
 * `unlocked` names the button that only renders when that dog capability is
 * genuinely open (MYK9-2598: Premium is included), so a stop that never drew
 * its content cannot pass on missing lock text alone. Overview carries no
 * Premium write and deliberately no upgrade teaser, so it has none.
 */
const STOPS: ReadonlyArray<{ name: string; path: string; unlocked?: string | RegExp }> = [
  { name: 'my-shows', path: '/my-entries' },
  { name: 'dog-overview', path: `/dogs/${SEED_DOG_ID}` },
  {
    name: 'dog-health',
    path: `/dogs/${SEED_DOG_ID}?section=records&view=health`,
    unlocked: 'Add Event',
  },
  {
    name: 'dog-training',
    path: `/dogs/${SEED_DOG_ID}?section=records&view=training`,
    unlocked: 'New Training Session',
  },
  {
    name: 'dog-pedigree',
    path: `/dogs/${SEED_DOG_ID}?section=records&view=pedigree`,
    unlocked: /^Add (Sire|Dam|Grandsire|Granddam)$/i,
  },
  {
    name: 'dog-titles',
    path: `/dogs/${SEED_DOG_ID}?section=career&view=titles`,
    unlocked: 'Log Result',
  },
  { name: 'payments', path: '/exhibitor/payments' },
  // No paid subscription: /subscription renders its included state (MYK9-2598).
  { name: 'subscription-included', path: '/subscription' },
];

async function settle(page: Page) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.evaluate(() => document.fonts?.ready).catch(() => undefined);
  await page.waitForTimeout(400);
}

/** Confirms the html theme trio is coherent — a split state is its own bug. */
async function expectThemeApplied(page: Page, theme: 'light' | 'dark', label: string) {
  const classes = await page.evaluate(() => document.documentElement.className);
  const isDark = theme === 'dark';

  expect(classes, `${label}: expected theme-${theme} on <html>, got "${classes}"`).toContain(
    isDark ? 'theme-dark' : 'theme-light'
  );
  // `dark` and `theme-dark` must move together — themeClasses.ts documents the
  // split state where one is set without the other.
  expect(
    /\bdark\b/.test(classes.replace('theme-dark', '')),
    `${label}: .dark and .theme-dark are out of sync ("${classes}")`
  ).toBe(isDark);
}

test.describe('Slice 5: journey matrix', () => {
  test.setTimeout(300_000);

  for (const viewport of VIEWPORTS) {
    for (const theme of THEMES) {
      test(`${viewport.name} / ${theme}: no clipping, theme coherent`, async ({ page }) => {
        // Seed the theme before the app boots so no stop renders mid-switch.
        await page.addInitScript(mode => {
          window.localStorage.setItem('theme', mode as string);
        }, theme);

        await signInAsTestUser(page, 'DEMO_EXHIBITOR');
        await page.setViewportSize({ width: viewport.width, height: viewport.height });

        for (const stop of STOPS) {
          await page.goto(stop.path);
          await settle(page);

          const label = `${stop.name} @ ${viewport.name}/${theme}`;
          await expectThemeApplied(page, theme, label);
          await expectNoHorizontalOverflow(page, label);
          // Premium is included: each dog capability is open (positive control)
          // and no dog stop shows a lock or upgrade prompt.
          if (stop.unlocked) {
            await expect(
              page.getByRole('button', { name: stop.unlocked }).first(),
              `${label}: expected the unlocked "${String(stop.unlocked)}" action`
            ).toBeVisible({ timeout: 20000 });
          }
          if (stop.name.startsWith('dog-')) await expectNoPremiumLock(page);
          if (stop.name === 'subscription-included') {
            await expect(
              page.getByText('Premium is included with your account.'),
              `${label}: expected the included state`
            ).toBeVisible({ timeout: 20000 });
            await expectNoPaidPromotion(page);
          }
        }

        // One screenshot per combination, from the densest stop.
        await page.goto(`/dogs/${SEED_DOG_ID}?section=records&view=health`);
        await settle(page);
        await page.screenshot({
          path: `${EVIDENCE_DIR}/journey-${viewport.name}-${theme}.png`,
          fullPage: true,
        });
      });
    }
  }
});

/**
 * Paid-mode gap (MYK9-2598, shape A).
 *
 * While Premium is included, no browser spec walks paid mode: the switch is one
 * row for the whole database, so a spec cannot hold it off while others run,
 * and no spec sets it off. Paid, founding, complimentary, scheduled, expired,
 * revoked and superseded resolution is unit-covered in resolveEntitlement.test.ts;
 * the server's agreement is SQL-covered in
 * supabase/tests/subscription_entitlement_grants_test.sql and
 * myk9_2598_premium_included_switch_test.sql, which set the switch themselves
 * inside a rolled-back transaction. Turning Premium back on as a paid tier gets
 * its own plan with its own browser walk.
 *
 * Browser-walked: included (this suite and the reconciliation walk).
 */
