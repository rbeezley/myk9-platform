import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { WaitListEntry } from '@/types/waitlist-types';
import {
  carriedOffers,
  placesOutsideShowCards,
  useRefreshEntriesWhenOfferCloses,
} from './waitlistOfferContext';
import { matchesEntryStatusFilter } from './statusFilterPredicate';
import { deriveStatusCounts } from './entryFilterCounts';
import {
  day,
  makeClass,
  makeRow,
  NOW as FIXTURE_NOW,
  toOrders,
} from '@/test/fixtures/myShowsFixtures';
import type { EntryClass, MyEntry } from './my-entries-types';

// MYK9-3294: an open offer is a class row in its show card, so the Wait list section leaves it
// out; every other place (waiting, terminal, an offer no card carries) stays in the section. The
// row, the section and the Waitlist chip read the same classification.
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

const openRow = { id: 'offer-entry', isOpenWaitlistOffer: true };
const sectionFor = (entries: WaitListEntry[], orders: MyEntry[]) =>
  placesOutsideShowCards(entries, carriedOffers(entries, orders, NOW));

describe('carriedOffers and placesOutsideShowCards', () => {
  it('leaves an open offer to its show card when its open-offer row is on My Shows', () => {
    const offer = place({});
    const waiting = place({ id: 'place-2', status: 'waiting', promotedEntryId: null });
    expect(sectionFor([offer, waiting], [order('o', [openRow])])).toEqual([waiting]);
    expect([...carriedOffers([offer, waiting], [order('o', [openRow])], NOW).keys()]).toEqual([
      'offer-entry',
    ]);
  });

  it('keeps an offer whose entry row is not on the page (offline, failed read, co-owner)', () => {
    const offer = place({});
    expect(sectionFor([offer], [order('o', [{ id: 'other', isOpenWaitlistOffer: true }])])).toEqual(
      [offer]
    );
  });

  it('keeps an offer whose row is no longer an open offer (paid, or read before it closed)', () => {
    const offer = place({});
    expect(sectionFor([offer], [order('o', [{ id: 'offer-entry' }])])).toEqual([offer]);
  });

  it('keeps a declined offer, which the section explains, though its row has not refreshed', () => {
    const declined = place({ status: 'declined' });
    expect(sectionFor([declined], [order('o', [openRow])])).toEqual([declined]);
  });
});

describe('the Waitlist filter and an open offer row', () => {
  const offerRow = {
    entryStatus: EntryStatus.PENDING,
    paymentStatus: PaymentStatus.PENDING,
    isOpenWaitlistOffer: true,
  };
  it('lists an open offer row under Waitlist, never under Pending', () => {
    expect(matchesEntryStatusFilter(offerRow, 'waitlist')).toBe(true);
    expect(matchesEntryStatusFilter(offerRow, 'any')).toBe(true);
    expect(matchesEntryStatusFilter(offerRow, 'pending')).toBe(false);
    expect(matchesEntryStatusFilter(offerRow, 'accepted')).toBe(false);
  });
});

describe('the status counts with a carried offer', () => {
  it('counts the offer once, as its class row under Waitlist, and never under Pending', () => {
    const rows = toOrders([
      makeRow({
        id: 'e-offer',
        showDate: day('2026-11-14'),
        entryStatus: EntryStatus.PENDING,
        paymentStatus: PaymentStatus.PENDING,
        classes: [
          makeClass({
            id: 'offer-entry',
            trialDate: day('2026-11-14'),
            entryStatus: EntryStatus.PENDING,
            paymentStatus: PaymentStatus.PENDING,
            isOpenWaitlistOffer: true,
          }),
        ],
      }),
    ]);
    const offer = place({});
    const carried = carriedOffers([offer], rows, FIXTURE_NOW);
    const { counts, surface } = deriveStatusCounts(rows, 'all', 'any', FIXTURE_NOW, {
      // What My Shows passes: the carried offer leaves the position counts.
      activePositionCount: 1 - carried.size,
      displayedPositionCount: placesOutsideShowCards([offer], carried).length,
      isLoadingPositions: false,
      isScoped: false,
    });
    expect(counts).toMatchObject({ any: 1, pending: 0, waitlist: 1 });
    expect(surface.showPositions).toBe(false);
  });
});

describe('useRefreshEntriesWhenOfferCloses', () => {
  it('re-reads the entries once when an open offer closes, not on first read or while loading', () => {
    const refresh = vi.fn();
    const { rerender } = renderHook(
      ({ ids, ready }: { ids: string[]; ready: boolean }) =>
        useRefreshEntriesWhenOfferCloses(ids, ready, refresh),
      { initialProps: { ids: ['a', 'b'], ready: true } }
    );
    expect(refresh).not.toHaveBeenCalled();
    rerender({ ids: [], ready: false });
    expect(refresh).not.toHaveBeenCalled();
    rerender({ ids: ['b', 'a'], ready: true });
    expect(refresh).not.toHaveBeenCalled();
    rerender({ ids: ['b'], ready: true });
    expect(refresh).toHaveBeenCalledTimes(1);
    rerender({ ids: ['b', 'c'], ready: true });
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
