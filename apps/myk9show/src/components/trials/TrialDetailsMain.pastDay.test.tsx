import { describe, it, expect, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import TrialDetailsMain from './TrialDetailsMain';
import type { Trial } from './types/trial.types';

const timelineProps = vi.hoisted(() => vi.fn());
const tableProps = vi.hoisted(() => vi.fn());
vi.mock('@/components/schedule', () => ({
  TrialTimeline: (props: unknown) => {
    timelineProps(props);
    return null;
  },
}));
vi.mock('./TrialDetail/TrialClassesTable', () => ({
  TrialClassesTable: (props: unknown) => {
    tableProps(props);
    return null;
  },
}));

describe('TrialDetailsMain past-day inputs (MYK9-3464)', () => {
  it("hands the timeline and the class list the trial's day and zone", () => {
    const trial = {
      id: 't1',
      showId: 's1',
      trialDate: '2020-01-01',
      timezone: 'America/Chicago',
      classes: [],
    } as unknown as Trial;

    const count = { total: 0, active: 0, completed: 0 };
    render(
      <TrialDetailsMain
        trial={trial}
        statistics={{ judges: count, classes: count, entries: count } as never}
      />
    );

    const day = { trialDate: '2020-01-01', trialTimezone: 'America/Chicago' };
    expect(timelineProps).toHaveBeenCalledWith(expect.objectContaining(day));
    expect(tableProps).toHaveBeenCalledWith(expect.objectContaining(day));
  });
});
