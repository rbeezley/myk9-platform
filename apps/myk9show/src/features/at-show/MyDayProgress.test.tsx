import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { MyDayProgress } from './MyDayProgress';
import { summarizeMyDay } from './myDaySummary';
import type { AtShowEntryDetail } from './myAtShowEntryDetails.helpers';
import type { QueuePlaces } from '@/hooks/queries/useMyEntryQueuePlaces';

function entry(o: Partial<AtShowEntryDetail> & { entryId: string }): AtShowEntryDetail {
  return {
    classId: 'c1',
    dogName: 'Rue',
    armband: '101',
    checkInStatus: 'checked-in',
    className: 'Container Novice A',
    expectedStartLabel: null,
    isRevisedStart: false,
    hasRunOrder: true,
    isScored: false,
    resultStatus: null,
    resultTimeSeconds: null,
    resultFaults: null,
    isPreliminary: false,
    selfCheckinState: 'allowed',
    trialLabel: null,
    ...o,
  };
}
const live = (entryId: string, place: number): QueuePlaces =>
  new Map([[entryId, { place, claimState: 'live' as const }]]);

describe('summarizeMyDay', () => {
  it('counts finished runs and leads with the first unfinished one', () => {
    const s = summarizeMyDay(
      [
        entry({ entryId: 'a', isScored: true }),
        entry({ entryId: 'b' }),
        entry({ entryId: 'c', isCancelled: true }),
      ],
      live('b', 5)
    );
    expect(s).toMatchObject({ totalRuns: 2, doneRuns: 1, allDone: false });
    expect(s.next).toMatchObject({ entryId: 'b', dogsAhead: 4 });
  });
  it('reads no dogs ahead without a live place (offline)', () => {
    const s = summarizeMyDay([entry({ entryId: 'b' })], undefined);
    expect(s.next?.dogsAhead).toBeNull();
  });
  it('is the same whatever the finished result was', () => {
    const q = summarizeMyDay(
      [entry({ entryId: 'a', isScored: true, resultStatus: 'qualified' })],
      undefined
    );
    const nq = summarizeMyDay(
      [entry({ entryId: 'a', isScored: true, resultStatus: 'nq' })],
      undefined
    );
    expect(q).toEqual(nq);
    expect(q.allDone).toBe(true);
  });
});

describe('summarizeMyDay: who leads, who is outstanding', () => {
  it('leads with the dog closest to the front, not the earliest class', () => {
    const s = summarizeMyDay(
      [entry({ entryId: 'a', dogName: 'Late' }), entry({ entryId: 'b', dogName: 'Close' })],
      live('b', 1)
    );
    expect(s.next?.entryId).toBe('b');
  });
  it('leads with a dog in the ring', () => {
    const s = summarizeMyDay(
      [entry({ entryId: 'a' }), entry({ entryId: 'b', checkInStatus: 'in-ring' })],
      live('a', 2)
    );
    expect(s.next).toMatchObject({ entryId: 'b', inRing: true });
  });
  it('is not finished while an entry awaits approval', () => {
    const s = summarizeMyDay(
      [entry({ entryId: 'a', isScored: true }), entry({ entryId: 'b', awaitingApproval: true })],
      undefined
    );
    expect(s).toMatchObject({ allDone: false, pendingApproval: 1, totalRuns: 1 });
  });
  it('leaves pulled dogs and cancelled classes out of the runs', () => {
    const s = summarizeMyDay(
      [
        entry({ entryId: 'a', checkInStatus: 'pulled' }),
        entry({ entryId: 'b', isCancelled: true }),
      ],
      undefined
    );
    expect(s.totalRuns).toBe(0);
  });
  it('says paper, not a countdown, for a paper class', () => {
    const s = summarizeMyDay([entry({ entryId: 'a', scoresOnPaper: true })], undefined);
    expect(s.next?.paper).toBe(true);
  });
});

describe('summarizeMyDay: review round 1 cases', () => {
  it('a running class outranks first place in a class that has not started', () => {
    const places: QueuePlaces = new Map([
      ['later', { place: 1, claimState: 'live' as const }],
      ['now', { place: 2, claimState: 'live' as const }],
    ]);
    const s = summarizeMyDay(
      [
        entry({ entryId: 'later', classStatus: 'upcoming' }),
        entry({ entryId: 'now', classStatus: 'in_progress' }),
      ],
      places
    );
    expect(s.next?.entryId).toBe('now');
  });
  it('leaves out an entry the lifecycle says will not run', () => {
    const s = summarizeMyDay([entry({ entryId: 'a', notRunning: true })], undefined);
    expect(s.totalRuns).toBe(0);
  });
  it('the server claim beats a cached paper flag', () => {
    const s = summarizeMyDay([entry({ entryId: 'a', scoresOnPaper: true })], live('a', 3));
    expect(s.next?.paper).toBe(false);
    expect(s.next?.dogsAhead).toBe(2);
  });
  it('keeps the not-checked-in and order-not-posted states', () => {
    const s = summarizeMyDay([entry({ entryId: 'a', checkInStatus: 'no-status' })], undefined);
    expect(s.next?.needsCheckIn).toBe(true);
    const t = summarizeMyDay([entry({ entryId: 'b', hasRunOrder: false })], undefined);
    expect(t.next?.orderPending).toBe(true);
  });
});

describe('summarizeMyDay: review round 2 cases', () => {
  it('a running class outranks a later class even when the running dog has no position', () => {
    const s = summarizeMyDay(
      [
        entry({ entryId: 'later', classStatus: 'upcoming' }),
        entry({ entryId: 'now', classStatus: 'in_progress', checkInStatus: 'no-status' }),
      ],
      live('later', 1)
    );
    expect(s.next?.entryId).toBe('now');
  });
  it('does not count a cancelled pending entry as outstanding approval', () => {
    const s = summarizeMyDay(
      [
        entry({ entryId: 'a', isScored: true }),
        entry({ entryId: 'b', awaitingApproval: true, isCancelled: true }),
      ],
      undefined
    );
    expect(s).toMatchObject({ pendingApproval: 0, allDone: true });
  });
});

describe('MyDayProgress', () => {
  it('shows the approval line when every entry is pending', () => {
    render(
      <MyDayProgress
        leadDogs={3}
        dataCurrent
        ringConflict={false}
        summary={summarizeMyDay([entry({ entryId: 'a', awaitingApproval: true })], undefined)}
      />
    );
    expect(screen.getByText('1 entry is awaiting approval')).toBeInTheDocument();
  });
  const props = { leadDogs: 3, dataCurrent: true, ringConflict: false };
  it('says Waiting, never a count, when places are unknown', () => {
    render(
      <MyDayProgress {...props} summary={summarizeMyDay([entry({ entryId: 'b' })], undefined)} />
    );
    expect(screen.getByTestId('my-day-how-soon')).toHaveTextContent('Waiting');
  });
  it('shows amber when approaching and You are next at the front', () => {
    const { rerender } = render(
      <MyDayProgress {...props} summary={summarizeMyDay([entry({ entryId: 'b' })], live('b', 3))} />
    );
    expect(screen.getByTestId('my-day-progress')).toHaveAttribute('data-proximity', 'approaching');
    expect(screen.getByTestId('my-day-how-soon')).toHaveTextContent('2 dogs ahead');
    rerender(
      <MyDayProgress {...props} summary={summarizeMyDay([entry({ entryId: 'b' })], live('b', 1))} />
    );
    expect(screen.getByTestId('my-day-how-soon')).toHaveTextContent("You're next");
  });
  it('claims finished only with current data', () => {
    const s = summarizeMyDay([entry({ entryId: 'a', isScored: true })], undefined);
    const { rerender } = render(<MyDayProgress {...props} summary={s} />);
    expect(screen.getByText('All your runs are finished for today')).toBeInTheDocument();
    rerender(<MyDayProgress {...props} dataCurrent={false} summary={s} />);
    expect(screen.queryByText('All your runs are finished for today')).not.toBeInTheDocument();
  });
  it('lets a two-ring warning lead', () => {
    render(
      <MyDayProgress
        {...props}
        ringConflict
        summary={summarizeMyDay([entry({ entryId: 'b' })], live('b', 2))}
      />
    );
    expect(screen.getByTestId('my-day-progress')).toHaveAttribute('data-proximity', 'conflict');
  });
});
