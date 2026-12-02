import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { waitlistClaimCustomerId, type ClaimCustomerDeps } from './claimCustomer';

function deps(overrides: Partial<ClaimCustomerDeps> = {}): ClaimCustomerDeps {
  return {
    readOfferExhibitors: vi.fn(async () => [
      { promoted_entry_id: 'entry-1', exhibitor_id: 'ex-1' },
    ]),
    readExhibitor: vi.fn(async () => ({ auth_user_id: 'auth-1', person_id: 'person-1' })),
    readAuthEmail: vi.fn(async () => 'exhibitor6@example.com'),
    getOrCreateCustomer: vi.fn(async () => 'cus_claimant'),
    ...overrides,
  };
}

describe('waitlistClaimCustomerId (MYK9-2681)', () => {
  it("gets the claimant's customer with their sign-in email and person, as normal checkout does", async () => {
    const d = deps();
    await expect(waitlistClaimCustomerId(d, ['entry-1'])).resolves.toBe('cus_claimant');
    expect(d.readOfferExhibitors).toHaveBeenCalledWith(['entry-1']);
    expect(d.readExhibitor).toHaveBeenCalledWith('ex-1');
    expect(d.readAuthEmail).toHaveBeenCalledWith('auth-1');
    expect(d.getOrCreateCustomer).toHaveBeenCalledWith(
      { id: 'auth-1', email: 'exhibitor6@example.com' },
      'person-1'
    );
  });

  it('names no customer for an entry that is not a waitlist offer (a mail-in payment request)', async () => {
    const d = deps({ readOfferExhibitors: vi.fn(async () => []) });
    await expect(waitlistClaimCustomerId(d, ['entry-1'])).resolves.toBeNull();
    expect(d.getOrCreateCustomer).not.toHaveBeenCalled();
  });

  it('names no customer when only some entries are offers', async () => {
    const d = deps();
    await expect(waitlistClaimCustomerId(d, ['entry-1', 'entry-2'])).resolves.toBeNull();
    expect(d.getOrCreateCustomer).not.toHaveBeenCalled();
  });

  it('names no customer when the offers belong to two exhibitors', async () => {
    const d = deps({
      readOfferExhibitors: vi.fn(async () => [
        { promoted_entry_id: 'entry-1', exhibitor_id: 'ex-1' },
        { promoted_entry_id: 'entry-2', exhibitor_id: 'ex-2' },
      ]),
    });
    await expect(waitlistClaimCustomerId(d, ['entry-1', 'entry-2'])).resolves.toBeNull();
    expect(d.getOrCreateCustomer).not.toHaveBeenCalled();
  });

  it('names no customer when one entry has two live offers', async () => {
    const d = deps({
      readOfferExhibitors: vi.fn(async () => [
        { promoted_entry_id: 'entry-1', exhibitor_id: 'ex-1' },
        { promoted_entry_id: 'entry-1', exhibitor_id: 'ex-2' },
      ]),
    });
    await expect(waitlistClaimCustomerId(d, ['entry-1'])).resolves.toBeNull();
    expect(d.getOrCreateCustomer).not.toHaveBeenCalled();
  });

  it('index.ts reads only live offers, as the exhibitor claim gate does', () => {
    const source = readFileSync(resolve(__dirname, 'index.ts'), 'utf8');
    const read = source.slice(source.indexOf('readOfferExhibitors: async entryIds => {'));
    const query = read.slice(0, read.indexOf('readExhibitor:'));
    expect(query).toContain(".eq('status', 'offered')");
    expect(query).toContain(".gt('offer_expires_at', new Date().toISOString())");
  });

  it('names no customer when the exhibitor has no profile', async () => {
    const d = deps({ readExhibitor: vi.fn(async () => null) });
    await expect(waitlistClaimCustomerId(d, ['entry-1'])).resolves.toBeNull();
    expect(d.getOrCreateCustomer).not.toHaveBeenCalled();
  });

  it('still makes the customer when the sign-in email cannot be read', async () => {
    const d = deps({ readAuthEmail: vi.fn(async () => null) });
    await expect(waitlistClaimCustomerId(d, ['entry-1'])).resolves.toBe('cus_claimant');
    expect(d.getOrCreateCustomer).toHaveBeenCalledWith(
      { id: 'auth-1', email: undefined },
      'person-1'
    );
  });
});
