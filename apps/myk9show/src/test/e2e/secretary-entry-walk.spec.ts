import { expect, test } from '@playwright/test';
import { signInAsSecretary } from './uat/shared/auth';
import { LIVE_SECRETARY_SHOW_ID } from './uat/shared/seededShows';

const TEST_SHOW_ID = LIVE_SECRETARY_SHOW_ID;
const DOG_CALL_NAME = 'Ranger';
// MYK9-3327: more than one dog is called Ranger, so search by the seeded one's AKC number.
// seed-demo.sql derives it from the dog id, so a reseed keeps it.
const DOG_SEARCH = 'SR034F848C';
const MOCK_CART_ID = '00000000-0000-4000-8000-00000000c001';

test.describe('Secretary Entry Walk', () => {
  test('full wizard walk: search dog → select → pick class → submit', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-05-15T12:00:00.000Z'));

    const errors: string[] = [];
    page.on('console', msg => {
      if (msg.type() === 'error') errors.push(`[${msg.type()}] ${msg.text()}`);
    });
    page.on('pageerror', err =>
      errors.push(`[pageerror] ${err.message}: ${err.stack?.slice(0, 200)}`)
    );

    await page.route('**/functions/v1/send-registration-email', async route => {
      await route.fulfill({
        status: 200,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-headers': '*',
          'access-control-allow-methods': 'POST, OPTIONS',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ ok: true }),
      });
    });

    await page.route('**/rest/v1/entry_carts**', async route => {
      const request = route.request();

      if (request.method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: 'null',
        });
        return;
      }

      if (request.method() === 'POST') {
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            id: MOCK_CART_ID,
            show_id: TEST_SHOW_ID,
            exhibitor_id: 'secretary-entry-walk-exhibitor',
            status: 'active',
            expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
            subtotal_cents: 0,
            platform_fee_cents: 0,
            total_cents: 0,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }),
        });
        return;
      }

      if (request.method() === 'PATCH') {
        await route.fulfill({ status: 204, body: '' });
        return;
      }

      await route.fallback();
    });

    await page.route('**/rest/v1/entry_cart_items**', async route => {
      const request = route.request();

      if (request.method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([]),
        });
        return;
      }

      if (request.method() === 'POST') {
        const requestBody = request.postDataJSON() as Record<string, unknown>;
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            id: 'secretary-entry-walk-cart-item',
            cart_id: MOCK_CART_ID,
            dog_id: requestBody.dog_id,
            class_id: requestBody.class_id,
            handler_id: null,
            entry_fee_cents: requestBody.entry_fee_cents,
            created_at: new Date().toISOString(),
            dog: null,
            class: null,
            handler: null,
          }),
        });
        return;
      }

      await route.fallback();
    });

    await page.route('**/rest/v1/enrollments**', async route => {
      const request = route.request();
      // An owner who already has a form for this show gets its payment
      // details PATCHed; keep that off the live row too.
      if (request.method() === 'PATCH') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([{ id: 'secretary-walk-registration', show_id: TEST_SHOW_ID }]),
        });
        return;
      }
      if (request.method() !== 'POST') return route.fallback();

      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'secretary-walk-registration',
          show_id: TEST_SHOW_ID,
          handler_id: 'secretary-walk-handler',
          confirmation_number: 'MK9-WALK001',
          payment_status: 'paid',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }),
      });
    });

    await page.route('**/rest/v1/rpc/submit_show_entries', async route => {
      const payload = route.request().postDataJSON() as {
        p_registration_id?: string;
        p_submission_id?: string;
        p_entries?: Array<{ dog_id: string }>;
      };

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          entries: (payload.p_entries ?? []).map((entry, index) => ({
            entry_id: `secretary-walk-entry-${index + 1}`,
            dog_id: entry.dog_id,
          })),
          registration_id: payload.p_registration_id ?? 'secretary-walk-registration',
          submission_id: payload.p_submission_id ?? 'secretary-walk-submission',
        }),
      });
    });

    await page.route('**/rest/v1/rpc/assign_armband', async route => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(9001),
      });
    });

    // MYK9-3327: the assigned number is queued back to the dog's armband row; keep it off the
    // live one.
    await page.route('**/rest/v1/armbands**', async route => {
      if (['GET', 'HEAD'].includes(route.request().method())) return route.fallback();

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([{ id: 'secretary-walk-armband', version: 2 }]),
      });
    });

    await page.route('**/rest/v1/entries**', async route => {
      const request = route.request();
      if (request.method() !== 'PATCH') return route.fallback();

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([{ id: 'secretary-walk-entry-1', armband: '9001' }]),
      });
    });

    await signInAsSecretary(page, `/secretary/register/${TEST_SHOW_ID}`);
    await page.goto(`/secretary/register/${TEST_SHOW_ID}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Choose dogs to enter' })).toBeVisible({
      timeout: 15000,
    });

    // ── Step 1: Find and select a dog ──────────────────────────────────────
    const searchInput = page
      .locator(
        'input[placeholder*="Search"], input[placeholder*="name"], input[placeholder*="breed"]'
      )
      .first();
    await searchInput.fill(DOG_SEARCH);
    await waitForDogSearch(page, DOG_SEARCH.toLowerCase());
    // Dismiss autocomplete dropdown with Escape, then wait for table to render.
    await page.keyboard.press('Escape');
    await expect(page.getByText(/1 dog/i)).toBeVisible({ timeout: 5000 });

    const dogCheckbox = page.getByRole('checkbox', {
      name: new RegExp(`Select ${DOG_CALL_NAME}`, 'i'),
    });
    await dogCheckbox.click();
    await expect(dogCheckbox).toHaveAttribute('aria-checked', 'true');

    // Click Next
    const nextBtn = page.getByRole('button', { name: /next/i });
    await expect(nextBtn).toBeEnabled();

    // ── Step 2: Classes ────────────────────────────────────────────────────
    await nextBtn.click();
    await expect(page.getByRole('heading', { name: /^Classes for / })).toBeVisible({
      timeout: 8000,
    });

    const containerCard = page
      .locator('.myk9-element-card')
      .filter({ hasText: 'Container' })
      .first();
    await expect(containerCard).toBeVisible({ timeout: 10000 });
    await containerCard
      .getByRole('checkbox', { name: /Enter .* in Container Novice A/ })
      .first()
      .click();
    await expect(page.getByText(/^1 class picked$/).first()).toBeVisible();

    // Click Next to step 3 (Payment; the handler defaults to the owner, MYK9-2020)
    const nextBtn2 = page.getByRole('button', { name: /next/i });
    await expect(nextBtn2).toBeEnabled();
    await nextBtn2.click();
    await page.waitForSelector('text=Payment Information', { timeout: 8000 });

    // MYK9-1742: a check from the envelope is recorded by its number.
    await page.getByRole('button', { name: /^Check received/ }).click();
    await page.getByLabel('Check number').fill('4417');

    // MYK9-3844: the secretary ticks the signed-form box themselves; until then Submit waits.
    const agreement = page.getByRole('checkbox', { name: /entry agreement/i });
    await expect(agreement).toHaveAttribute('aria-checked', 'false', { timeout: 5000 });
    const submitEntry = page.getByRole('button', { name: /^Submit entry$/ });
    await expect(submitEntry).toBeDisabled();
    await agreement.click();

    // ── Step 4: Confirmation ──
    await expect(submitEntry).toBeEnabled();
    await submitEntry.click();

    await expect(page.getByRole('heading', { name: /^Entry submitted\./i })).toBeVisible({
      timeout: 10000,
    });

    // MYK9-1742: the next paper form starts here, with nothing carried over. MYK9-3326: it
    // opens on the new-person form; closing that panel returns to the dog search.
    await expect(page.getByRole('button', { name: 'Return to Entry Forms' })).toBeVisible();
    await page.getByRole('button', { name: 'Add another entry' }).click();
    await expect(page.getByLabel(/First Name/i)).toBeVisible({ timeout: 15000 });
    await expect(page).toHaveURL(new RegExp(`/secretary/register/${TEST_SHOW_ID}$`));
    // The first Escape leaves the new-person form for the panel's steps; the second closes it.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Add Person' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Choose dogs to enter' })).toBeVisible();
    await expect(searchInput).toBeFocused();
    await expect(searchInput).toHaveValue('');
    expect(errors).toHaveLength(0);
  });
});

async function waitForDogSearch(page: import('@playwright/test').Page, query: string) {
  await page.waitForResponse(
    response =>
      response.url().includes('/rest/v1/dogs') &&
      response.request().method() === 'GET' &&
      response.url().toLowerCase().includes(query),
    { timeout: 10000 }
  );
}
