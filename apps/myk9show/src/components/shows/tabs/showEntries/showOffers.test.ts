import { describe, expect, it } from 'vitest';
import { fromPartial } from '@total-typescript/shoehorn';
import type { WaitListEntry } from '@/types/waitlist-types';
import { listedAsOffer, offerMoney } from './showOffers';

const offered = (overrides: Partial<WaitListEntry> = {}) =>
  fromPartial<WaitListEntry>({
    status: 'offered',
    joinedVia: 'online',
    offerExpiresAt: '2030-10-01T00:00:00Z',
    promotedEntryId: 'entry-1',
    ...overrides,
  });

describe('show page wait-list offers (MYK9-3365)', () => {
  const before = new Date('2030-09-30T00:00:00Z');
  const after = new Date('2030-10-02T00:00:00Z');

  it('asks for payment only while the spot can still be claimed', () => {
    expect(offerMoney([offered()], before)).toBe('due');
    expect(offerMoney([offered()], after)).toBe('checking');
    expect(offerMoney([offered({ status: 'expired' })], after)).toBe('none');
  });

  it('keeps a mail-in spot due, which the club holds past any stored time', () => {
    expect(offerMoney([offered({ joinedVia: 'mail_in' })], after)).toBe('due');
  });

  it('stands in only for an unpaid entry whose place is on the page', () => {
    const listed = listedAsOffer([offered()]);

    expect(listed('entry-1', 'pending-payment')).toBe(true);
    expect(listed('entry-1', 'confirmed')).toBe(false);
    expect(listed('entry-2', 'pending-payment')).toBe(false);
  });
});
