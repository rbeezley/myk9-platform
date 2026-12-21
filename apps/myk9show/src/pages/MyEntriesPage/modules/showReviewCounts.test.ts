import { describe, expect, it } from 'vitest';
import { mapEntryStatus } from '@/services/entryDisplay/entryStatusUiAdapter';
import { getEntryStatusKindForDisplay } from '@/services/entryDisplay/entryDisplaySelectors';
import { makeClass, makeRow } from '@/test/fixtures/myShowsFixtures';
import type { EntryClass } from './my-entries-types';
import { countShowReview } from './showReviewCounts';

/** A class row as production maps it from the raw `entry_status` and `check_in_status`. */
function rowFrom(id: string, raw: string, checkIn: string | null = null): EntryClass {
  return makeClass({
    id,
    entryStatus: mapEntryStatus(raw),
    entryStatusKind: getEntryStatusKindForDisplay(raw, checkIn),
    ...(checkIn ? { checkInStatus: checkIn as EntryClass['checkInStatus'] } : {}),
  });
}

function count(...classes: EntryClass[]) {
  return countShowReview([makeRow({ classes })]);
}

describe('countShowReview', () => {
  it('counts accepted and pending-review classes apart', () => {
    expect(
      count(rowFrom('a1', 'accepted'), rowFrom('a2', 'confirmed'), rowFrom('p1', 'pending'))
    ).toEqual({ accepted: 2, pendingReview: 1 });
  });

  // Codex, PR 5555: payment is not acceptance. A raw `paid` row is kind `accepted` but still
  // waits on the secretary, as do promotion-expired and move-up-requested rows.
  it('keeps paid, promotion-expired and move-up-requested rows in pending review', () => {
    expect(
      count(
        rowFrom('paid', 'paid'),
        rowFrom('pe', 'promotion-expired'),
        rowFrom('mu', 'move-up-requested')
      )
    ).toEqual({ accepted: 0, pendingReview: 3 });
  });

  it('leaves out waitlist places, removed rows and a class pulled on the day', () => {
    expect(
      count(
        rowFrom('wl', 'waitlisted'),
        rowFrom('wd', 'withdrawn'),
        rowFrom('na', 'not_accepted'),
        { ...rowFrom('del', 'accepted'), deletedAt: '2026-10-01' },
        rowFrom('pulled', 'accepted', 'pulled'),
        rowFrom('a1', 'accepted')
      )
    ).toEqual({ accepted: 1, pendingReview: 0 });
  });

  it('counts a checked-in class as accepted, not as waiting on the secretary', () => {
    expect(count(rowFrom('ci', 'checked-in'))).toEqual({ accepted: 1, pendingReview: 0 });
  });

  // Codex, PR 5560: scored classes stay accepted, so the total holds as a multi-day show runs.
  it('keeps completed and in-ring classes in the accepted count beside upcoming ones', () => {
    expect(
      count(
        rowFrom('done', 'completed'),
        rowFrom('scored', 'confirmed', 'completed'),
        rowFrom('ring', 'confirmed', 'in-ring'),
        rowFrom('next', 'accepted')
      )
    ).toEqual({ accepted: 4, pendingReview: 0 });
  });
});
