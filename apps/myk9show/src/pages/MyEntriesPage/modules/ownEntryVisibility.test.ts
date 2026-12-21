import { describe, expect, it } from 'vitest';
import { hideOffersShownOnWaitlistCards } from './ownEntryVisibility';
import type { EntryClass, MyEntry } from './my-entries-types';

// MYK9-2811: the wait-list card is the one place an open offer appears until it
// is paid, but only when the card is on the page.
function order(id: string, classes: Array<Partial<EntryClass> & { id: string }>): MyEntry {
  return { id, classes } as unknown as MyEntry;
}

const paid = order('paid', [{ id: 'entry-1' }]);
const offer = order('offer', [{ id: 'offer-entry', isOpenWaitlistOffer: true }]);

describe('hideOffersShownOnWaitlistCards', () => {
  it('leaves an offer to its wait-list card when the card is on the page', () => {
    expect(
      hideOffersShownOnWaitlistCards([paid, offer], [{ promotedEntryId: 'offer-entry' }])
    ).toEqual([paid]);
  });

  it('keeps the offer listed when no card names it (offline, failed read, co-owner)', () => {
    const entries = [paid, offer];
    expect(hideOffersShownOnWaitlistCards(entries, [])).toBe(entries);
    expect(hideOffersShownOnWaitlistCards(entries, [{ promotedEntryId: 'another-offer' }])).toBe(
      entries
    );
  });

  it('never hides a paid entry, even one a card still names', () => {
    const settled = order('settled', [{ id: 'offer-entry', isOpenWaitlistOffer: false }]);
    expect(hideOffersShownOnWaitlistCards([settled], [{ promotedEntryId: 'offer-entry' }])).toEqual(
      [settled]
    );
  });
});
