import { describe, expect, it } from 'vitest';
import { buildShowMapTree } from '../showMapTree';
import { getAttentionActions } from '../showMapActions';
import { computeShowDeskPendingSignals } from '../showDeskPendingSignals';
import type { Show } from '@/types/show-types';
import type { SyncableTrial } from '@/store/trial-store-types';
import type { ShowMapClassInput, ShowMapEntryInput } from '../showMapTypes';

// MYK9-3738: after a show closes every class reads Completed, entered or not.
const show = { id: 'show-1', name: 'Spring Trial', organization: 'AKC' } as Show;
const trial = { id: 'trial-1', showId: 'show-1', trialDate: '2026-05-15' } as SyncableTrial;

const completed: ShowMapClassInput = {
  id: 'class-1',
  trialId: 'trial-1',
  name: 'Exterior Novice A',
  status: 'Completed',
  judgeSignedOffAt: '2026-05-15T20:00:00Z',
  entryCount: 1,
};
const scored: ShowMapEntryInput = {
  id: 'e1',
  class_id: 'class-1',
  entry_status: 'accepted',
  is_scored: true,
  result_status: 'qualified',
};
const posted = {
  resultsReleasedAt: '2026-05-15T21:00:00Z',
  resultsVerifiedAt: '2026-05-15T20:30:00Z',
};

function owed(cls: ShowMapClassInput, entries: ShowMapEntryInput[]) {
  const tree = buildShowMapTree({ show, trials: [trial], classes: [cls], entries });
  return {
    review: getAttentionActions('root', { tree }).filter(a => a.id === 'review-results').length,
    closeOut:
      computeShowDeskPendingSignals({ showId: 'show-1', tree, entries: [] }).find(
        s => s.id === 'results-pending-closeout'
      )?.count ?? 0,
  };
}

const NOTHING = { review: 0, closeOut: 0 };
const ONE = { review: 1, closeOut: 1 };

describe('results check-and-post reminders (MYK9-3738)', () => {
  it('asks nothing of a class nobody entered', () => {
    expect(owed({ ...completed, entryCount: 0 }, [])).toEqual(NOTHING);
  });

  it('asks nothing of a class whose only dogs were pulled or withdrawn', () => {
    const entries = [
      { ...scored, is_scored: false, result_status: null, check_in_status: 'pulled' },
      { id: 'e2', class_id: 'class-1', entry_status: 'withdrawn' },
    ];
    expect(owed({ ...completed, entryCount: 0 }, entries)).toEqual(NOTHING);
  });

  it.each(['submitted', 'waitlisted'])(
    'asks nothing of a class left with only a %s entry',
    status => {
      const entries = [{ id: 'e2', class_id: 'class-1', entry_status: status }];
      expect(owed({ ...completed, entryCount: 0 }, entries)).toEqual(NOTHING);
    }
  );

  it('asks nothing of a class already checked and posted', () => {
    expect(owed({ ...completed, ...posted }, [scored])).toEqual(NOTHING);
  });

  it('still asks for a scored class that is not posted', () => {
    expect(owed(completed, [scored])).toEqual(ONE);
  });

  it('asks again when a correction cleared the check on a posted class', () => {
    expect(owed({ ...completed, ...posted, resultsVerifiedAt: null }, [scored])).toEqual(ONE);
  });

  it('does not treat an unread entry list as an empty class', () => {
    expect(owed({ ...completed, entryCount: null }, [])).toEqual(ONE);
  });
});
