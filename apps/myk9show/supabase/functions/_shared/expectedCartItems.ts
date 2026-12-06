// MYK9-2340, Part 2 of docs/plan-cart-server-first.md: checkout prices the cart
// the exhibitor saw. Pay sends the ids of the lines on screen as
// `expected_item_ids`; under the checkout lease stripe-checkout compares them with
// the cart's rows and refuses (409, CART_CHANGED) when they differ: a second tab
// or device changed the cart, a removal was still in flight when Pay was
// pressed, or the list on screen is stale after Back from Stripe. A request
// without the field (an app from before this change) skips the check.
// Deno-free so it runs under vitest.

/** Answered with CART_CHANGED_MESSAGE; the cart page reloads its lines on it. */
export const CART_CHANGED_CODE = 'cart_changed';

/** More lines than any real cart holds; a larger list is refused as malformed. */
const MAX_EXPECTED_ITEM_IDS = 500;

export type ParsedExpectedItemIds =
  { ok: true; ids: readonly string[] | null } | { ok: false; error: 'Invalid expected_item_ids' };

/** `undefined` or `null`: no check (ids null). Otherwise a list of non-empty strings. */
export function parseExpectedItemIds(value: unknown): ParsedExpectedItemIds {
  if (value === undefined || value === null) return { ok: true, ids: null };
  if (
    !Array.isArray(value) ||
    value.length > MAX_EXPECTED_ITEM_IDS ||
    !value.every(id => typeof id === 'string' && id.length > 0)
  ) {
    return { ok: false, error: 'Invalid expected_item_ids' };
  }
  return { ok: true, ids: value as string[] };
}

/** True when the screen showed exactly the cart's rows: no line missing, extra or swapped. */
export function cartMatchesScreen(
  expectedIds: readonly string[],
  rowIds: readonly string[]
): boolean {
  const expected = new Set(expectedIds);
  const rows = new Set(rowIds);
  if (expected.size !== rows.size) return false;
  for (const id of rows) {
    if (!expected.has(id)) return false;
  }
  return true;
}
