/** A cancelled show reads "Cancelled" on every entry-status surface, not "Entries Closed". */
import { describe, expect, it } from 'vitest';
import {
  entryPendingReasonFor,
  getEntryStatus,
  isEntryWindowNotOpen,
} from '@/utils/entryStatusUtils';
import { pendingEntryCopy } from '@/features/_shared/landing/pendingEntryCopy';
import type { Show } from '@/types/show-types';

const show = (status: string): Show =>
  ({
    id: 'show-cancelled',
    name: 'Cancelled Show',
    status,
    entryOpenDate: '2026-10-01T00:00:00+00:00',
    entryCloseDate: '2026-10-20T00:00:00+00:00',
    onlineEntriesEnabled: true,
    startDate: '2026-11-11',
    endDate: '2026-11-11',
    entryWindowTimeZone: 'America/Chicago',
  }) as Show;

describe('getEntryStatus for a cancelled show', () => {
  it('says Cancelled and refuses entries when the window has closed', () => {
    const info = getEntryStatus(show('cancelled'), false, {
      now: new Date('2026-12-21T18:00:00Z'),
    });
    expect(info.status).toBe('cancelled');
    expect(info.label).toBe('Cancelled');
    expect(info.canEnter).toBe(false);
  });

  it('says Cancelled even while the window would still be open', () => {
    const info = getEntryStatus(show('cancelled'), false, {
      now: new Date('2026-10-10T18:00:00Z'),
    });
    expect(info.label).toBe('Cancelled');
    expect(info.canEnter).toBe(false);
  });

  it('keeps the window wording for a show that is not cancelled', () => {
    const info = getEntryStatus(show('published'), false, {
      now: new Date('2026-12-21T18:00:00Z'),
    });
    expect(info.label).toBe('Entries Closed');
  });
});

describe('a cancelled show on the public landing', () => {
  it('withholds Enter with a pending reason and says cancelled', () => {
    expect(entryPendingReasonFor('cancelled')).toBe('cancelled');
    expect(isEntryWindowNotOpen('cancelled')).toBe(true);
    expect(
      pendingEntryCopy({ entryPendingReason: 'cancelled', timezone: 'America/Chicago' }).sentence
    ).toBe('This show was cancelled.');
  });
});
