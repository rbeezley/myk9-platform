import { expect, test } from '@playwright/test';
import { signInAsAdmin } from '../helpers/testUsers';

const fixtureShows = [
  { id: 'e2e-payout-ledger-show', name: 'Responsive Payout Trial', status: null },
  {
    id: 'e2e-payout-ledger-pending',
    name: 'Greater Metropolitan Scent Work Association Autumn Championship Trial Weekend',
    status: 'pending',
  },
  { id: 'e2e-payout-ledger-failed', name: 'Failed Transfer Trial', status: 'failed' },
  { id: 'e2e-payout-ledger-approval', name: 'Approval Trial', status: 'awaiting_approval' },
  { id: 'e2e-payout-ledger-paid', name: 'Paid Out Trial', status: 'completed' },
];

function jsonResponse(body: unknown) {
  const count = Array.isArray(body) ? body.length : 1;
  return {
    status: 200,
    contentType: 'application/json',
    headers: { 'content-range': count ? `0-${count - 1}/${count}` : '*/0' },
    body: JSON.stringify(body),
  };
}

/**
 * Keep this geometry check independent of the current staging ledger contents.
 * The page still uses the real site-admin sign-in and route guard; only the
 * read-only ledger/financial responses are fixture-backed so the test always
 * has one row to measure at both audited widths.
 */
async function mockLedgerReads(page: Parameters<typeof signInAsAdmin>[0]) {
  await page.route('**/rest/v1/**', async route => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith('/entries')) {
      await route.fulfill(
        jsonResponse(
          fixtureShows.map(show => ({
            id: `${show.id}-entry`,
            show_id: show.id,
            entry_status: 'accepted',
            entry_fee: 5000,
            payment_method: 'online',
            payment_status: 'paid',
            refund_amount: 0,
            refund_decision: null,
          }))
        )
      );
      return;
    }
    if (pathname.endsWith('/shows')) {
      await route.fulfill(
        jsonResponse(
          fixtureShows.map(show => ({
            id: show.id,
            name: show.name,
            club_id: 'e2e-payout-ledger-club',
            end_date: '2026-06-13',
            club: { name: 'Responsive Kennel Club of the Greater Tri-County Area' },
          }))
        )
      );
      return;
    }
    if (pathname.endsWith('/show_payouts')) {
      await route.fulfill(
        jsonResponse(
          fixtureShows
            .filter(show => show.status)
            .map(show => ({
              id: `${show.id}-payout`,
              show_id: show.id,
              amount_cents: 465000,
              status: show.status,
              stripe_transfer_id:
                show.status === 'completed' ? 'tr_1QxE2ELongTransferId0000' : null,
              completed_at: show.status === 'completed' ? '2026-06-20T01:00:00Z' : null,
              created_at: '2026-06-16T01:00:00Z',
            }))
        )
      );
      return;
    }
    if (pathname.endsWith('/platform_settings')) {
      await route.fulfill(
        jsonResponse([
          {
            platform_fee_percent: 7,
            platform_fee_flat_cents: 0,
            platform_fee_min_cents: 0,
          },
        ])
      );
      return;
    }
    await route.continue();
  });

  await page.route('**/rest/v1/rpc/financial_reconciliation_summary', route =>
    route.fulfill(
      jsonResponse([
        {
          order_count: 0,
          gross_charged_cents: 0,
          entry_subtotal_cents: 0,
          platform_fee_cents: 0,
          processing_fee_cents: 0,
          processing_fee_pending_count: 0,
          pending_fee_platform_fee_cents: 0,
          pending_fee_refunded_cents: 0,
          refunded_cents: 0,
          make_whole_refunded_cents: 0,
          snapshot_missing_count: 0,
          non_entry_order_count: 0,
          non_entry_gross_cents: 0,
          non_entry_refunded_cents: 0,
          non_entry_make_whole_refunded_cents: 0,
          payout_count: 0,
          payout_completed_cents: 0,
          payout_pending_cents: 0,
          payout_failed_cents: 0,
          payout_failed_count: 0,
          club_funded_refunded_cents: 0,
          pending_fee_club_funded_refunded_cents: 0,
        },
      ])
    )
  );
  await page.route('**/rest/v1/rpc/financial_reconciliation_payouts', route =>
    route.fulfill(jsonResponse([]))
  );
}

test.describe('Payout ledger responsive row', () => {
  test('keeps show, amount, settle date and status readable without sideways scrolling', async ({
    page,
  }) => {
    await mockLedgerReads(page);
    await signInAsAdmin(page, '/admin/payouts');

    const region = page.getByRole('region', { name: 'Payout ledger', exact: true });
    const rows = page.getByTestId('payout-ledger-row');
    await expect(rows).toHaveCount(fixtureShows.length);

    // 1050 is just past where the seven-column table takes over.
    for (const width of [375, 820, 1024, 1050, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(rows.first()).toBeVisible();
      const overflow = await region.evaluate(el => el.scrollWidth - el.clientWidth);
      expect(overflow, `${width}px ledger scrolls sideways`).toBeLessThanOrEqual(0);

      // Each show is still announced under its column name.
      for (const show of fixtureShows) {
        await expect(region.getByRole('cell', { name: `Show ${show.name}` })).toBeVisible();
      }

      const regionBox = (await region.boundingBox())!;
      for (const row of await rows.all()) {
        const cells = row.getByRole('cell');
        await expect(cells).toHaveCount(7);
        // Show, net owed, settle date, status (column order).
        for (const index of [1, 4, 5, 6]) {
          const cell = cells.nth(index);
          await expect(cell).toBeVisible();
          const box = (await cell.boundingBox())!;
          expect(box.x, `${width}px cell ${index} left edge`).toBeGreaterThanOrEqual(regionBox.x);
          expect(box.x + box.width, `${width}px cell ${index} right edge`).toBeLessThanOrEqual(
            Math.min(width, regionBox.x + regionBox.width) + 1
          );
          const clipped = await cell.evaluate(el => el.scrollWidth - el.clientWidth);
          expect(clipped, `${width}px cell ${index} content spills`).toBeLessThanOrEqual(0);
        }
      }
    }
  });
});
