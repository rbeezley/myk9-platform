import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  CLAIMANT_UNRESOLVED_MESSAGE,
  claimSessionFields,
  waitlistClaimant,
  type ClaimCustomerDeps,
  type WaitlistClaimant,
} from './claimCustomer';

function deps(overrides: Partial<ClaimCustomerDeps> = {}): ClaimCustomerDeps {
  return {
    readOfferExhibitors: vi.fn(async () => [
      { promoted_entry_id: 'entry-1', exhibitor_id: 'ex-1' },
    ]),
    readExhibitor: vi.fn(async () => ({ auth_user_id: 'auth-1', person_id: 'person-1' })),
    readAuthEmail: vi.fn(async () => 'exhibitor6@example.com'),
    getOrCreateCustomer: vi.fn(async () => 'cus_claimant'),
    readCustomerRowId: vi.fn(async () => 'sc-claimant'),
    ...overrides,
  };
}

const CLAIMANT: WaitlistClaimant = {
  authUserId: 'auth-1',
  stripeCustomerId: 'cus_claimant',
  customerRowId: 'sc-claimant',
};

const indexSource = () => readFileSync(resolve(__dirname, 'index.ts'), 'utf8');

describe('waitlistClaimant (MYK9-2681)', () => {
  it("gets the claimant's customer with their sign-in email and person, as normal checkout does", async () => {
    const d = deps();
    await expect(waitlistClaimant(d, ['entry-1'])).resolves.toEqual(CLAIMANT);
    expect(d.readOfferExhibitors).toHaveBeenCalledWith(['entry-1']);
    expect(d.readExhibitor).toHaveBeenCalledWith('ex-1');
    expect(d.readAuthEmail).toHaveBeenCalledWith('auth-1');
    expect(d.getOrCreateCustomer).toHaveBeenCalledWith(
      { id: 'auth-1', email: 'exhibitor6@example.com' },
      'person-1'
    );
    expect(d.readCustomerRowId).toHaveBeenCalledWith('cus_claimant');
  });

  it('names no claimant for an entry that is not a waitlist offer (a mail-in payment request)', async () => {
    const d = deps({ readOfferExhibitors: vi.fn(async () => []) });
    await expect(waitlistClaimant(d, ['entry-1'])).resolves.toBeNull();
    expect(d.getOrCreateCustomer).not.toHaveBeenCalled();
  });

  it('names no claimant when only some entries are offers', async () => {
    const d = deps();
    await expect(waitlistClaimant(d, ['entry-1', 'entry-2'])).resolves.toBeNull();
    expect(d.getOrCreateCustomer).not.toHaveBeenCalled();
  });

  it('names no claimant when the offers belong to two exhibitors', async () => {
    const d = deps({
      readOfferExhibitors: vi.fn(async () => [
        { promoted_entry_id: 'entry-1', exhibitor_id: 'ex-1' },
        { promoted_entry_id: 'entry-2', exhibitor_id: 'ex-2' },
      ]),
    });
    await expect(waitlistClaimant(d, ['entry-1', 'entry-2'])).resolves.toBeNull();
    expect(d.getOrCreateCustomer).not.toHaveBeenCalled();
  });

  it('names no claimant when one entry has two live offers', async () => {
    const d = deps({
      readOfferExhibitors: vi.fn(async () => [
        { promoted_entry_id: 'entry-1', exhibitor_id: 'ex-1' },
        { promoted_entry_id: 'entry-1', exhibitor_id: 'ex-2' },
      ]),
    });
    await expect(waitlistClaimant(d, ['entry-1'])).resolves.toBeNull();
    expect(d.getOrCreateCustomer).not.toHaveBeenCalled();
  });

  it('index.ts reads only live offers, as the exhibitor claim gate does', () => {
    const read = indexSource().slice(
      indexSource().indexOf('readOfferExhibitors: async entryIds => {')
    );
    const query = read.slice(0, read.indexOf('readExhibitor:'));
    expect(query).toContain(".eq('status', 'offered')");
    expect(query).toContain(".gt('offer_expires_at', new Date().toISOString())");
  });

  it('names no claimant when the exhibitor has no profile', async () => {
    const d = deps({ readExhibitor: vi.fn(async () => null) });
    await expect(waitlistClaimant(d, ['entry-1'])).resolves.toBeNull();
    expect(d.getOrCreateCustomer).not.toHaveBeenCalled();
  });

  it('still makes the customer when the sign-in email cannot be read', async () => {
    const d = deps({ readAuthEmail: vi.fn(async () => null) });
    await expect(waitlistClaimant(d, ['entry-1'])).resolves.toEqual(CLAIMANT);
    expect(d.getOrCreateCustomer).toHaveBeenCalledWith(
      { id: 'auth-1', email: undefined },
      'person-1'
    );
  });

  describe('a failed lookup is never "no claimant"', () => {
    it('throws when the offers cannot be read', async () => {
      const d = deps({
        readOfferExhibitors: vi.fn(async () => {
          throw new Error('waitlist offers unreadable');
        }),
      });
      await expect(waitlistClaimant(d, ['entry-1'])).rejects.toThrow(/unreadable/);
    });

    it('throws when the exhibitor profile cannot be read', async () => {
      const d = deps({
        readExhibitor: vi.fn(async () => {
          throw new Error('exhibitor profile unreadable');
        }),
      });
      await expect(waitlistClaimant(d, ['entry-1'])).rejects.toThrow(/unreadable/);
    });

    it('throws when the claimant customer cannot be made', async () => {
      const d = deps({ getOrCreateCustomer: vi.fn(async () => null) });
      await expect(waitlistClaimant(d, ['entry-1'])).rejects.toThrow(/no Stripe customer/);
      expect(d.readCustomerRowId).not.toHaveBeenCalled();
    });

    it('throws when the customer row cannot be found', async () => {
      const d = deps({ readCustomerRowId: vi.fn(async () => null) });
      await expect(waitlistClaimant(d, ['entry-1'])).rejects.toThrow(/no stripe_customers row/);
    });

    it('index.ts answers a failed lookup with a retryable 503 before any link is made', () => {
      const source = indexSource();
      const call = source.indexOf('await waitlistClaimant(claimCustomerDeps, entry_ids)');
      expect(call).toBeGreaterThan(-1);
      const handler = source.slice(call, source.indexOf('withShowLinkLock(', call));
      expect(handler).toContain(
        'return corsResponse(corsHeaders, { error: CLAIMANT_UNRESOLVED_MESSAGE }, 503);'
      );
      expect(CLAIMANT_UNRESOLVED_MESSAGE).toMatch(/try again/i);
    });
  });
});

describe('claimSessionFields (owner: split by who opens it)', () => {
  it("names the customer only on the claimant's own signed-in request", () => {
    expect(claimSessionFields(CLAIMANT, 'auth-1')).toEqual({ customerId: 'cus_claimant' });
  });

  it("keeps a secretary's shareable link a guest Checkout, carrying the claimant row server-side", () => {
    expect(claimSessionFields(CLAIMANT, 'auth-secretary')).toEqual({
      claimantCustomerRowId: 'sc-claimant',
    });
  });

  it('adds nothing when the link has no claimant', () => {
    expect(claimSessionFields(null, 'auth-secretary')).toEqual({});
  });

  it('index.ts hands the split fields, and only those, to the session builder', () => {
    const source = indexSource();
    // The caller is the signed-in user (userId), compared against the claimant's account.
    expect(source).toMatch(
      /claimSessionFields\(\s*await waitlistClaimant\(claimCustomerDeps, entry_ids\),\s*userId\s*\)/
    );
    expect(source).toContain('...claimFields,');
    expect(source).not.toContain('customer_email');
  });
});
