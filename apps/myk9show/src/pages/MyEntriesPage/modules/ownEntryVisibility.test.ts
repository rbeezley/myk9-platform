import { describe, expect, it } from 'vitest';
import type { WaitListEntry } from '@/types/waitlist-types';
import { placesOutsideShowCards } from './waitlistOfferContext';
import type { EntryClass, MyEntry } from './my-entries-types';

// MYK9-3294: an open offer is a class row in its show card, so the Wait list section leaves it
// out; every other place (waiting, terminal, an offer no card carries) stays in the section.
function order(id: string, classes: Array<Partial<EntryClass> & { id: string }>): MyEntry {
  return { id, classes } as unknown as MyEntry;
}

const NOW = new Date('2026-07-13T12:00:00.000Z');
const place = (overrides: Partial<WaitListEntry>): WaitListEntry =>
  ({
    id: 'place-1',
    status: 'offered',
    joinedVia: 'online',
    offerExpiresAt: '2026-07-14T10:00:00.000Z',
    promotedEntryId: 'offer-entry',
    ...overrides,
  }) as WaitListEntry;

describe('placesOutsideShowCards', () => {
  it('leaves an open offer to its show card when its entry row is on My Shows', () => {
    const offer = place({});
    const waiting = place({ id: 'place-2', status: 'waiting', promotedEntryId: null });
    expect(
      placesOutsideShowCards([offer, waiting], [order('o', [{ id: 'offer-entry' }])], NOW)
    ).toEqual([waiting]);
  });

  it('keeps an offer whose entry row is not on the page (offline, failed read, co-owner)', () => {
    const offer = place({});
    expect(placesOutsideShowCards([offer], [order('o', [{ id: 'other' }])], NOW)).toEqual([offer]);
  });

  it('keeps a declined or expired offer, which the section explains', () => {
    const declined = place({ status: 'declined' });
    expect(placesOutsideShowCards([declined], [order('o', [{ id: 'offer-entry' }])], NOW)).toEqual([
      declined,
    ]);
  });
});
