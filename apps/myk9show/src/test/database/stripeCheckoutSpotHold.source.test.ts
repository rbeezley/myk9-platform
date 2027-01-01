/**
 * MYK9-1012: stripe-checkout holds the spots BEFORE the Stripe page opens and
 * the page lives exactly as long as the hold. The orchestration is unit-tested
 * in `_shared/cartSpotHold.test.ts`; `stripe-checkout/index.ts` is a
 * `Deno.serve` module vitest cannot run, so its wiring is pinned here. Each pin
 * names a line whose removal would let a page outlive its hold, open without
 * one, or read the payer's own hold as a full class.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  resolve(__dirname, '../../../supabase/functions/stripe-checkout/index.ts'),
  'utf8'
);
const compact = source.replace(/\s+/g, ' ');

describe('stripe-checkout holds spots for the life of the Stripe page', () => {
  it('runs one checkout per cart: claims the lease first and always ends it', () => {
    const claimAt = compact.indexOf('const claim = await claimCartCheckout(supabase, lease);');
    expect(claimAt).toBeGreaterThan(-1);
    expect(compact.indexOf('checkoutUnderLease(')).toBeGreaterThan(claimAt);
    expect(compact).toContain(
      "if (claim.kind === 'in_progress') { return corsResponse( corsHeaders, { error: CHECKOUT_IN_PROGRESS_MESSAGE, code: CHECKOUT_IN_PROGRESS_CODE }, 409 ); }"
    );
    expect(compact).toContain('} finally { const ended = await endCartCheckout(supabase, lease);');
    // The cart is read again under the lease, never only before it. Since
    // MYK9-1010 (Codex round 2) the re-read goes through checkoutLeasedCart,
    // which also gates that snapshot (its behavior: leasedCheckoutCart.test.ts).
    expect(
      compact.indexOf(
        'return await checkoutLeasedCart<CheckoutCart>({ reload: () => loadCheckoutCart(cart_id),'
      )
    ).toBeGreaterThan(claimAt);
  });

  it('opens a new page only through createSessionUnderHold, with the hold expiry', () => {
    expect(compact).toContain(
      'const created = await createSessionUnderHold( supabase, lease, holdUntilEpoch, cart.updated_at, expiresAtEpoch => openReservedCardPage(cardPages, formDue.lines, () => stripe.checkout.sessions.create({'
    );
    // MYK9-3780: and only this one call opens an entry page, so none skips its reservation.
    expect(
      source.match(
        /stripe\.checkout\.sessions\.create\(\{\s*customer: customerId,\s*line_items: lineItems/g
      )
    ).toHaveLength(1);
    // The page's expiry is the hold's, not a second clock.
    expect(compact).toContain('expires_at: expiresAtEpoch,');
    expect(source).not.toContain('31 * 60');
  });

  it('links the page and ties its holds in one call, handing it out only when linked', () => {
    expect(compact).toContain(
      'const sessionExpiresAtEpoch = session.expires_at ?? holdUntilEpoch;'
    );
    expect(compact).toContain(
      'const link = await linkCartCheckout(supabase, lease, { sessionId: session.id, sessionExpiresAtEpoch, expectedUpdatedAt: cart.updated_at, heldCount,'
    );
    for (const refusal of ['cart_changed', 'holds_lost', 'error']) {
      expect(compact).toContain(`if (link.kind === '${refusal}') {`);
    }
    // No second path writes the session link.
    expect(source).not.toMatch(/stripe_checkout_session_id: session\.id/);
  });

  it("re-takes the hold for a reused page, for that page's own expiry", () => {
    expect(compact).toContain(
      'holdCartSpots( supabase, lease, reusedExpiresAtEpoch, cart.updated_at, reused.id )'
    );
  });

  it('answers a cart edited since it was read with 409, on both paths (Codex P2 on #2755)', () => {
    expect(compact).toContain(
      'if (error instanceof CartChangedError) { console.log(`Cart ${cart_id} changed before its spots were held`); return corsResponse(corsHeaders, { error: CART_CHANGED_MESSAGE }, 409); }'
    );
    expect(compact).toContain("if (hold.kind === 'cart_changed') {");
  });

  it('answers a refused line with 409 before any page exists', () => {
    expect(compact).toContain('if (error instanceof CartHoldRefusedError) {');
    expect(compact).toContain(
      "{ error: describeRefusedLines(error.lines, cart.items), code: 'spots_unavailable' }, 409"
    );
  });

  it('decides the class gate on entries alone: a hold never removes a line', () => {
    expect(compact).toMatch(
      /supabase\.rpc\( ?'class_entry_availability', classGateRpcArgs\(classIds\) ?\)/
    );
  });
});
