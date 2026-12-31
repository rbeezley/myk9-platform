import type { Page } from '@playwright/test';
import { installSharedStagingWriteGuard } from '../helpers/sharedStagingWriteGuard';
import { LIVE_REGISTRATION_SHOW_ID } from '../uat/shared/seededShows';
import { RECOVERABLE_CART_LOOKUP_SELECT_PARAM } from '@/store/cartStore.pickCart.constants';

/** An in-memory entry cart, so a wizard walk leaves no rows behind on a shared database. */
export const MOCK_CART_ID = 'e2e-mocked-entry-cart';
const SHOW_ID = LIVE_REGISTRATION_SHOW_ID;

export interface CapturedWrites {
  cartItem?: Record<string, unknown>;
}

interface SeededCart {
  cart: Record<string, unknown>;
  cartItem: Record<string, unknown>;
}

export async function preventSharedEntryWrites(
  page: Page,
  captured: CapturedWrites,
  seed?: SeededCart
) {
  let cart: Record<string, unknown> | null = seed?.cart ?? null;
  let cartItem: Record<string, unknown> | null = seed?.cartItem ?? null;
  await installSharedStagingWriteGuard(page, { strictRpcWrites: true });
  await page.route('**/functions/v1/**', route => route.abort());
  await page.route('**/rest/v1/entry_carts**', async route => {
    const request = route.request();

    if (request.method() === 'GET') {
      // The recoverable-cart lookup (MYK9-650) is a LIST read with an item
      // count; every other cart GET here is a single-row read.
      const isLookup =
        new URL(request.url()).searchParams.get('select') === RECOVERABLE_CART_LOOKUP_SELECT_PARAM;
      const body = isLookup
        ? cart
          ? [{ ...cart, entry_cart_items: [{ count: cartItem ? 1 : 0 }] }]
          : []
        : cart;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });
      return;
    }

    if (request.method() === 'POST') {
      cart = {
        ...request.postDataJSON(),
        id: MOCK_CART_ID,
        show_id: SHOW_ID,
        status: 'active',
        expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
        subtotal_cents: 0,
        platform_fee_cents: 0,
        total_cents: 0,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        show: { id: SHOW_ID, name: 'E2E Online Entry Show' },
      };
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify(cart),
      });
      return;
    }

    if (request.method() === 'PATCH') {
      if (cart) Object.assign(cart, request.postDataJSON());
      await route.fulfill({ status: 204, body: '' });
      return;
    }

    await route.fallback();
  });

  await page.route('**/rest/v1/entry_cart_items**', async route => {
    const request = route.request();

    if (request.method() === 'DELETE') {
      cartItem = null;
      await route.fulfill({ status: 204, body: '' });
      return;
    }

    if (request.method() === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(cartItem ? [cartItem] : []),
      });
      return;
    }

    if (request.method() === 'POST') {
      captured.cartItem = request.postDataJSON() as Record<string, unknown>;
      cartItem = {
        ...captured.cartItem,
        id: 'e2e-mocked-cart-item',
        cart_id: MOCK_CART_ID,
        handler_id: null,
        created_at: new Date().toISOString(),
        dog: null,
        class: null,
        handler: null,
      };
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify(cartItem),
      });
      return;
    }

    await route.fallback();
  });

  await page.route('**/rest/v1/enrollments**', async route => {
    if (route.request().method() === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: 'null',
      });
      return;
    }

    await route.abort();
  });
  // The cart's load-time closed-class drop (MYK9-656) is a VOLATILE write on
  // the mocked cart, so answer it here like the other cart writes: nothing to
  // drop, which is what the real RPC returns for a class that is still open.
  await page.route('**/rest/v1/rpc/reconcile_cart_closed_classes', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
  );
  await page.route('**/rest/v1/rpc/submit_show_entries', route => route.abort());
  await page.route('**/rest/v1/rpc/assign_armband', route => route.abort());
  await page.route('**/functions/v1/send-registration-email', route => route.abort());
}
