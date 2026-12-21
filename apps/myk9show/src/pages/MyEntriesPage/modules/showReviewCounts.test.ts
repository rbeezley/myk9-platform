import { describe, expect, it } from 'vitest';
import { EntryStatus } from '@/types/show-registration-types';
import { makeClass, makeRow } from '@/test/fixtures/myShowsFixtures';
import { countShowReview } from './showReviewCounts';

describe('countShowReview', () => {
  it('counts accepted and pending-review classes apart, so paid never stands in for accepted', () => {
    const order = makeRow({
      classes: [
        makeClass({ id: 'a1', entryStatus: EntryStatus.ACCEPTED }),
        makeClass({ id: 'a2', entryStatus: EntryStatus.ACCEPTED }),
        makeClass({ id: 'p1', entryStatus: EntryStatus.PENDING }),
      ],
    });

    expect(countShowReview([order])).toEqual({ accepted: 2, pendingReview: 1 });
  });

  it('leaves out rows the club is no longer deciding on, and waitlist places', () => {
    const order = makeRow({
      classes: [
        makeClass({ id: 'w1', entryStatus: EntryStatus.CANCELLED }),
        makeClass({ id: 'd1', entryStatus: EntryStatus.ACCEPTED, deletedAt: '2026-10-01' }),
        makeClass({ id: 'wl', entryStatus: EntryStatus.WAITLIST }),
        makeClass({ id: 'a1', entryStatus: EntryStatus.ACCEPTED }),
      ],
    });

    expect(countShowReview([order])).toEqual({ accepted: 1, pendingReview: 0 });
  });
});
