import { describe, expect, it } from 'vitest';
import {
  splitCartItemsByJudgeDayCapacity,
  type CartClassCapacity,
  type CartJudgeDayCapacity,
} from './cartCapacitySplit';
import { serverWaitlistClassIds, type CartTestLine } from '@/test/utils/cartWaitlistFixtures';
import type { JudgeDayCapacity } from '@/types/waitlist-types';

function item(id: string, classId: string, allowWaitlist = true): CartTestLine {
  return {
    id,
    cart_id: 'cart-1',
    class_id: classId,
    dog_id: `dog-${id}`,
    handler_id: null,
    handler_name: null,
    entry_fee_cents: 2500,
    jump_height: null,
    special_requests: null,
    junior_fee_declared: false,
    created_at: '2026-06-28T00:00:00.000Z',
    class: {
      id: classId,
      name: classId,
      level: null,
      trial_id: 'trial-1',
    },
    serverTakesWaitlist: allowWaitlist,
  };
}

/** The split, told which classes take a wait list the way the server's read reports them. */
function split(
  lines: CartTestLine[],
  days: readonly CartJudgeDayCapacity[],
  spots: readonly CartClassCapacity[] = []
) {
  return splitCartItemsByJudgeDayCapacity(lines, days, spots, serverWaitlistClassIds(lines));
}

function judgeDay(availableSpots: number, classIds: string[]): JudgeDayCapacity {
  return {
    judgeId: 'judge-1',
    judgeName: 'Judge Judy',
    showDate: '2026-09-01',
    capacity: 10,
    confirmedCount: 9,
    waitlistCount: 0,
    mailInReserved: 0,
    availableSpots,
    classIds,
    classNames: classIds,
  };
}

describe('splitCartItemsByJudgeDayCapacity', () => {
  // MYK9-3355 (Codex round 3): a wait-list request filed before Pay holds the earlier lines is
  // refused by the server ("a spot opened") while the day still has a spot. MYK9-3891 (owner,
  // "Show it before they pay"): such a line is a DEFERRED wait-list request, filed after the
  // hold; only a day full before the cart wait-lists at once. Without a wait list, blocked.
  it('consumes judge-day spots with the cart, deferring the line the cart crowds out', () => {
    const result = split(
      [item('first', 'class-a'), item('second', 'class-b')],
      [judgeDay(1, ['class-a', 'class-b'])]
    );

    expect(result.confirmedItemIds).toEqual(new Set(['first']));
    expect(result.waitlistItemIds).toEqual(new Set());
    expect(result.deferredWaitlistItemIds).toEqual(new Set(['second']));
    expect(result.blockedItems).toEqual([]);
    expect(result.fullReasonByItemId.get('second')?.takenByCart).toBe(true);
  });

  it('blocks the line the cart crowds out when its class takes no wait list', () => {
    const result = split(
      [item('first', 'class-a'), item('second', 'class-b', false)],
      [judgeDay(1, ['class-a', 'class-b'])]
    );

    expect(result.deferredWaitlistItemIds).toEqual(new Set());
    expect(result.blockedItems.map(line => line.id)).toEqual(['second']);
  });

  it('wait-lists a line whose judge day was full before the cart', () => {
    const result = split([item('only', 'class-a')], [judgeDay(0, ['class-a'])]);

    expect(result.waitlistItemIds).toEqual(new Set(['only']));
    expect(result.fullReasonByItemId.get('only')?.takenByCart).toBeUndefined();
  });

  it('blocks the cart item that exceeds capacity when its class does not allow waitlist', () => {
    const denied = item('denied', 'class-b', false);

    const result = split([item('first', 'class-a'), denied], [judgeDay(1, ['class-a', 'class-b'])]);

    expect(result.confirmedItemIds).toEqual(new Set(['first']));
    expect(result.waitlistItemIds).toEqual(new Set());
    expect(result.blockedItems).toEqual([denied]);
  });

  it('blocks a class at its per-class limit even when judge-day capacity remains', () => {
    const result = split(
      [item('limited', 'class-limited', false)],
      [judgeDay(5, ['class-limited'])],
      [{ classId: 'class-limited', availableSpots: 0 }]
    );

    expect(result.confirmedItemIds).toEqual(new Set());
    expect(result.waitlistItemIds).toEqual(new Set());
    expect(result.blockedItems).toEqual([item('limited', 'class-limited', false)]);
  });

  it('keeps a recovered unpaid entry payable after its class fills', () => {
    const recovered = { ...item('recovered', 'class-limited', false), entry_id: 'entry-1' };

    const result = split(
      [recovered],
      [judgeDay(0, ['class-limited'])],
      [{ classId: 'class-limited', availableSpots: 0 }]
    );

    expect(result.confirmedItemIds).toEqual(new Set(['recovered']));
    expect(result.waitlistItemIds).toEqual(new Set());
    expect(result.blockedItems).toEqual([]);
  });

  it('does not let a recovered entry consume an available spot from a judge day', () => {
    const recovered = { ...item('recovered', 'class-open', false), entry_id: 'entry-1' };
    const newItem = item('new', 'class-open', true);

    const result = split([recovered, newItem], [judgeDay(1, ['class-open'])]);

    expect(result.confirmedItemIds).toEqual(new Set(['recovered', 'new']));
    expect(result.waitlistItemIds).toEqual(new Set());
    expect(result.blockedItems).toEqual([]);
  });
});

// MYK9-753: the split reads every judge day a class runs on, with each day's
// real remaining spots from get_show_class_judge_day_availability.
describe('splitCartItemsByJudgeDayCapacity per judge day (MYK9-753)', () => {
  const day = (judgeId: string, availableSpots: number, classIds: string[]) => ({
    judgeId,
    showDate: '2026-10-10',
    availableSpots,
    classIds,
  });

  it('holds back the second of two lines on the same day when one spot is left', () => {
    const result = split(
      [item('first', 'interior'), item('second', 'container', false)],
      [day('alma', 1, ['interior', 'container'])]
    );

    expect(result.confirmedItemIds).toEqual(new Set(['first']));
    expect(result.blockedItems.map(line => line.id)).toEqual(['second']);
    expect(result.fullReasonByItemId.get('second')).toEqual({
      kind: 'judge-day',
      judgeId: 'alma',
      showDate: '2026-10-10',
      takenByCart: true,
    });
  });

  it('lets lines on different judge days each use their own day', () => {
    const result = split(
      [item('on-alma', 'interior', false), item('on-bert', 'exterior', false)],
      [day('alma', 1, ['interior']), day('bert', 1, ['exterior'])]
    );

    expect(result.confirmedItemIds).toEqual(new Set(['on-alma', 'on-bert']));
    expect(result.blockedItems).toEqual([]);
    expect(result.fullReasonByItemId.size).toBe(0);
  });

  it('blocks a line whose judge day is full, naming that day', () => {
    const result = split([item('on-alma', 'interior', false)], [day('alma', 0, ['interior'])]);

    expect(result.blockedItems.map(line => line.id)).toEqual(['on-alma']);
    expect(result.fullReasonByItemId.get('on-alma')).toEqual({
      kind: 'judge-day',
      judgeId: 'alma',
      showDate: '2026-10-10',
    });
  });

  // MYK9-3891: two dogs, one spot. The second is a wait-list request, filed after Pay's hold.
  it('counts cart lines against a class limit, and says the class is what is full', () => {
    const result = split(
      [item('first', 'buried'), item('second', 'buried')],
      [],
      [{ classId: 'buried', availableSpots: 1 }]
    );

    expect(result.confirmedItemIds).toEqual(new Set(['first']));
    expect(result.deferredWaitlistItemIds).toEqual(new Set(['second']));
    expect(result.blockedItems).toEqual([]);
    expect(result.fullReasonByItemId.get('second')).toEqual({ kind: 'class', takenByCart: true });
  });

  // Codex round 3: two dogs share the last class spot and the last show spot. The second is
  // crowded out by the cart on both limits: never an immediate wait-list request (MYK9-3891: a
  // deferred one).
  it('defers the line crowded out of the last class and show spot', () => {
    const result = splitCartItemsByJudgeDayCapacity(
      [item('first', 'buried'), item('second', 'buried')],
      [],
      [{ classId: 'buried', availableSpots: 1 }],
      ['buried'],
      1
    );

    expect(result.confirmedItemIds).toEqual(new Set(['first']));
    expect(result.waitlistItemIds).toEqual(new Set());
    expect(result.deferredWaitlistItemIds).toEqual(new Set(['second']));
    expect(result.fullReasonByItemId.get('second')).toEqual({ kind: 'class', takenByCart: true });
  });
});

// MYK9-3355: the show's total entry limit is one budget shared by every line in the cart.
describe('splitCartItemsByJudgeDayCapacity show total (MYK9-3355)', () => {
  const lines = [
    item('first', 'class-a', false),
    item('second', 'class-b', true),
    item('third', 'class-c', false),
  ];

  it('sends lines to wait lists only when the show has no spots left at all', () => {
    const result = splitCartItemsByJudgeDayCapacity(
      lines,
      [],
      [],
      serverWaitlistClassIds(lines),
      0
    );

    expect(result.confirmedItemIds).toEqual(new Set());
    expect(result.waitlistItemIds).toEqual(new Set(['second']));
    expect(result.blockedItems.map(line => line.id)).toEqual(['first', 'third']);
    expect(result.fullReasonByItemId.get('second')).toEqual({ kind: 'show', spotsLeft: 0 });
  });

  // Codex round 2: a wait-list request filed before Pay holds the payable lines is refused while
  // the show still has a spot ("a spot opened"). MYK9-3891: past the last spots, a class with a
  // wait list defers its request until after the hold; one without is blocked.
  it('defers or blocks, never wait-lists at once, the lines past the show budget', () => {
    const result = splitCartItemsByJudgeDayCapacity(
      lines,
      [],
      [],
      serverWaitlistClassIds(lines),
      1
    );

    expect(result.confirmedItemIds).toEqual(new Set(['first']));
    expect(result.waitlistItemIds).toEqual(new Set());
    expect(result.deferredWaitlistItemIds).toEqual(new Set(['second']));
    expect(result.blockedItems.map(line => line.id)).toEqual(['third']);
    expect(result.fullReasonByItemId.get('second')).toEqual({
      kind: 'show',
      spotsLeft: 1,
      takenByCart: true,
    });
  });

  it('places nothing against the show when it has no limit', () => {
    const result = splitCartItemsByJudgeDayCapacity(
      lines,
      [],
      [],
      serverWaitlistClassIds(lines),
      null
    );
    expect(result.confirmedItemIds).toEqual(new Set(['first', 'second', 'third']));
  });

  it('does not spend the show budget on a line its class already holds back', () => {
    const result = splitCartItemsByJudgeDayCapacity(
      lines,
      [],
      [{ classId: 'class-a', availableSpots: 0 }],
      serverWaitlistClassIds(lines),
      1
    );
    expect(result.fullReasonByItemId.get('first')).toEqual({ kind: 'class' });
    expect(result.confirmedItemIds).toEqual(new Set(['second']));
  });
});

describe('a trial with its own entry limit (MYK9-3672)', () => {
  const lines = [item('a', 'c1'), item('b', 'c2'), item('c', 'other-trial')];
  const splitFor = (availableSpots: number) =>
    splitCartItemsByJudgeDayCapacity(lines, [], [], serverWaitlistClassIds(lines), null, [
      { trialId: 'trial-1', availableSpots, classIds: ['c1', 'c2'] },
    ]);

  it('sends every line of a full trial to the waitlist and leaves other trials alone', () => {
    const result = splitFor(0);
    expect(result.waitlistItemIds).toEqual(new Set(['a', 'b']));
    expect(result.confirmedItemIds).toEqual(new Set(['c']));
    expect(result.fullReasonByItemId.get('a')).toEqual({
      kind: 'trial',
      trialId: 'trial-1',
      spotsLeft: 0,
    });
  });

  it('shares the last spots across its classes and blocks the line that finds none', () => {
    const result = splitFor(1);
    expect(result.confirmedItemIds).toEqual(new Set(['a', 'c']));
    expect(result.waitlistItemIds).toEqual(new Set());
    expect(result.fullReasonByItemId.get('b')).toEqual({
      kind: 'trial',
      trialId: 'trial-1',
      spotsLeft: 1,
      takenByCart: true,
    });
  });
});
