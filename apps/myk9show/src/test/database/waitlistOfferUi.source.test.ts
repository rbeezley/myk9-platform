import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const hook = readFileSync(
  resolve(__dirname, '../../hooks/queries/useMyWaitlistEntries.ts'),
  'utf8'
);
const section = readFileSync(
  resolve(__dirname, '../../pages/MyEntriesPage/modules/WaitListSection.tsx'),
  'utf8'
);
// MYK9-3294: the pay button lives in Needs your attention; the shared hook owns the deep-link focus.
const attentionOffer = readFileSync(
  resolve(__dirname, '../../pages/MyEntriesPage/modules/AttentionOfferItem.tsx'),
  'utf8'
);
const actions = readFileSync(
  resolve(__dirname, '../../pages/MyEntriesPage/modules/useWaitlistActions.ts'),
  'utf8'
);

describe('My Entries waitlist-offer recovery wiring', () => {
  it('fetches the promoted entry for actions and fetches a terminal row only when the owner deep-links to it', () => {
    expect(hook).toContain('promoted_entry_id');
    expect(hook).toContain('focusedOfferId: string | null = null');
    // MYK9-3328: one read holds both, so they cannot disagree; the linked row is still
    // read by id, for its owner, and only when there is a link.
    expect(hook).toMatch(/linkedId\s*\?\s*supabase/);
    expect(hook).toContain(".eq('id', linkedId)");
    expect(hook).toContain(".eq('exhibitor_id', exhibitorId)");
  });

  it('returns from Stripe to the same existing My Entries offer and invokes only owner-scoped functions', () => {
    expect(hook).toContain("new URL('/exhibitor/entries', window.location.origin)");
    expect(hook).toContain("returnUrl.searchParams.set('waitlistOffer', waitlistEntryId)");
    expect(hook).toContain("supabase.functions.invoke('stripe-payment-link'");
    expect(hook).toContain("supabase.functions.invoke('decline-waitlist-offer'");
  });

  it('renders accessible offer actions and focuses the deep-linked row without a new route', () => {
    expect(section).toContain('role="region"');
    expect(attentionOffer).toContain('Review price and pay');
    expect(attentionOffer).toContain('min-h-[44px]');
    expect(section).toContain('Decline');
    expect(section).toContain('min-h-[44px]');
    expect(actions).toContain("scrollIntoView({ behavior: 'smooth', block: 'center' })");
    for (const source of [section, attentionOffer, actions])
      expect(source).not.toContain('WaitListPaymentPage');
  });
});
