import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { MyDayProgress } from './MyDayProgress';
import { summarizeMyDay } from './myDaySummary';
import type { AtShowEntryDetail } from './myAtShowEntryDetails.helpers';
import type { ClassProgressByEntry, QueuePlaces } from '@/hooks/queries/useMyEntryQueuePlaces';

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

describe('summarizeMyDay: list order decides who is next', () => {
  it('names the first unfinished dog in the list, whatever later places say', () => {
    const s = summarizeMyDay(
      [
        entry({ entryId: 'am', dogName: 'Morning' }),
        entry({ entryId: 'pm', dogName: 'Afternoon' }),
      ],
      new Map([
        ['am', { place: 6, claimState: 'live' as const }],
        ['pm', { place: 1, claimState: 'live' as const }],
      ])
    );
    expect(s.next?.entryId).toBe('am');
  });
  it('treats a completed check-in as done', () => {
    const s = summarizeMyDay([entry({ entryId: 'a', checkInStatus: 'completed' })], undefined);
    expect(s).toMatchObject({ doneRuns: 1, allDone: true });
  });
});

describe('summarizeMyDay: review round 1 cases', () => {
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
  it('hedges the finished line and asks to recheck when the data is not current', () => {
    const s = summarizeMyDay([entry({ entryId: 'a', isScored: true })], undefined);
    const { rerender } = render(<MyDayProgress {...props} summary={s} />);
    expect(screen.getByText('Your runs look finished for today')).toBeInTheDocument();
    expect(screen.queryByText(/Check once you are back online/)).not.toBeInTheDocument();
    rerender(<MyDayProgress {...props} dataCurrent={false} summary={s} />);
    expect(screen.getByText(/Check once you are back online/)).toBeInTheDocument();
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

describe('class progress (MYK9-3080)', () => {
  const progress = (
    claimState: 'live' | 'paper' | 'stale',
    finished = 11,
    total = 24
  ): ClassProgressByEntry => new Map([['a', { finished, total, claimState }]]);
  const summary = (p?: ClassProgressByEntry) =>
    summarizeMyDay([entry({ entryId: 'a' })], live('a', 3), p);

  it('carries the class count for a live class', () => {
    expect(summary(progress('live')).next?.classProgress).toEqual({ finished: 11, total: 24 });
  });
  it('the class claim beats a stale cached paper flag when the dog has no place', () => {
    // paper -> device: the replica still says paper, the server says live
    const toDevice = summarizeMyDay(
      [entry({ entryId: 'a', checkInStatus: 'no-status', scoresOnPaper: true })],
      undefined,
      progress('live')
    );
    expect(toDevice.next?.paper).toBe(false);
    expect(toDevice.next?.classProgress).toEqual({ finished: 11, total: 24 });
    // device -> paper: the replica says device, the server says paper (no count shown)
    const toPaper = summarizeMyDay(
      [entry({ entryId: 'a', checkInStatus: 'no-status', scoresOnPaper: false })],
      undefined,
      progress('paper')
    );
    expect(toPaper.next?.paper).toBe(true);
    expect(toPaper.next?.classProgress).toBeNull();
  });
  it('claims no number for a paper or quiet class, or without a server answer', () => {
    expect(summary(progress('paper')).next?.classProgress).toBeNull();
    expect(summary(progress('stale')).next?.classProgress).toBeNull();
    expect(summary(undefined).next?.classProgress).toBeNull();
  });
  it('shows "11 of 24 dogs have finished this class" with a neutral bar', () => {
    render(
      <MyDayProgress
        summary={summary(progress('live'))}
        leadDogs={3}
        dataCurrent
        ringConflict={false}
      />
    );
    expect(screen.getByText('11 of 24 dogs have finished this class')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '11');
  });
  it('says "dog has" for a class of one and shows nothing without a count', () => {
    const { unmount } = render(
      <MyDayProgress
        summary={summary(progress('live', 0, 1))}
        leadDogs={3}
        dataCurrent
        ringConflict={false}
      />
    );
    expect(screen.getByText('0 of 1 dog has finished this class')).toBeInTheDocument();
    unmount();
    render(<MyDayProgress summary={summary()} leadDogs={3} dataCurrent ringConflict={false} />);
    expect(screen.queryByTestId('my-day-class-progress')).toBeNull();
  });
});
