import { describe, expect, it } from 'vitest';
import {
  cartCapacityFromJudgeDays,
  type ClassJudgeDayAvailabilityRow,
} from './cartCapacityFromJudgeDays';
import { splitCartItemsByJudgeDayCapacity } from './cartCapacitySplit';
import type { CartItemWithDetails } from '@/store/cartStore';

function row(overrides: Partial<ClassJudgeDayAvailabilityRow>): ClassJudgeDayAvailabilityRow {
  return {
    class_id: 'interior',
    class_max_entries: null,
    class_entry_count: 0,
    class_remaining: null,
    class_full: false,
    allow_waitlist: false,
    self_service_block: null,
    judge_id: null,
    show_date: null,
    day_capacity: null,
    day_taken: null,
    day_mail_in_reserved: null,
    day_remaining: null,
    ...overrides,
  };
}

function line(id: string, classId: string): CartItemWithDetails {
  return {
    id,
    cart_id: 'cart-1',
    class_id: classId,
    dog_id: `dog-${id}`,
    handler_id: null,
    handler_name: null,
    entry_fee_cents: 3000,
    jump_height: null,
    special_requests: null,
    junior_fee_declared: false,
    created_at: '2026-09-25T00:00:00.000Z',
    class: { id: classId, name: classId, level: null, trial_id: 'trial-1' },
  };
}

// The server's rows: Interior is judged by Alma (her day is full); Exterior by
// Bert (3 left); Buried has no judge and one class spot left. One judge per class.
const serverRows: ClassJudgeDayAvailabilityRow[] = [
  row({
    class_id: 'interior',
    judge_id: 'alma',
    show_date: '2026-10-10',
    day_remaining: 0,
    self_service_block: 'full',
  }),
  row({ class_id: 'exterior', judge_id: 'bert', show_date: '2026-10-10', day_remaining: 3 }),
  row({ class_id: 'buried', class_max_entries: 2, class_entry_count: 1, class_remaining: 1 }),
];

describe('cartCapacityFromJudgeDays', () => {
  it('keeps every judge day, with its own remaining spots', () => {
    const facts = cartCapacityFromJudgeDays(serverRows);

    expect(facts.judgeDays).toEqual([
      { judgeId: 'alma', showDate: '2026-10-10', availableSpots: 0, classIds: ['interior'] },
      { judgeId: 'bert', showDate: '2026-10-10', availableSpots: 3, classIds: ['exterior'] },
    ]);
    expect(facts.classSpots).toEqual([{ classId: 'buried', availableSpots: 1 }]);
  });

  it('reads a class the server calls full as having no spots', () => {
    const facts = cartCapacityFromJudgeDays([
      row({ class_id: 'buried', class_max_entries: 2, class_remaining: 1, class_full: true }),
    ]);
    expect(facts.classSpots).toEqual([{ classId: 'buried', availableSpots: 0 }]);
  });

  // MYK9-3355: the show's spots left, the same on every row; absent (an older database) = no limit.
  it("reads the show's spots left, and no limit when the server sends none", () => {
    expect(
      cartCapacityFromJudgeDays([
        row({ class_id: 'buried', show_remaining: 2 }),
        row({ class_id: 'exterior', show_remaining: 2 }),
      ]).showSpots
    ).toBe(2);
    expect(cartCapacityFromJudgeDays([row({ class_id: 'buried' })]).showSpots).toBeNull();
  });

  // MYK9-3355: the class verdict stays the class's own; a show at its total reaches the cart as
  // show_remaining 0, so the line is held back with the show named, not the class.
  it('names the show, not the class, when only the show is at its total', () => {
    const facts = cartCapacityFromJudgeDays([
      row({ class_id: 'buried', show_remaining: 0 }),
      row({ class_id: 'exterior', show_remaining: 0 }),
    ]);
    expect(facts.classSpots).toEqual([]);

    const decision = splitCartItemsByJudgeDayCapacity(
      [line('buried-line', 'buried'), line('exterior-line', 'exterior')],
      facts.judgeDays,
      facts.classSpots,
      facts.waitlistClassIds,
      facts.showSpots
    );
    expect(decision.blockedItems.map(item => item.id)).toEqual(['buried-line', 'exterior-line']);
    expect(decision.fullReasonByItemId.get('buried-line')).toEqual({ kind: 'show', spotsLeft: 0 });
  });

  it("blocks the class on Alma's full day but still pays Bert's class", () => {
    const facts = cartCapacityFromJudgeDays(serverRows);
    const decision = splitCartItemsByJudgeDayCapacity(
      [line('interior-line', 'interior'), line('exterior-line', 'exterior')],
      facts.judgeDays,
      facts.classSpots,
      facts.waitlistClassIds
    );

    expect(decision.blockedItems.map(item => item.id)).toEqual(['interior-line']);
    expect(decision.fullReasonByItemId.get('interior-line')).toEqual({
      kind: 'judge-day',
      judgeId: 'alma',
      showDate: '2026-10-10',
    });
    expect(decision.confirmedItemIds).toEqual(new Set(['exterior-line']));
  });

  // MYK9-1019: the server reports the EFFECTIVE allow_waitlist (class, else show); the cart
  // takes it as given, whatever its day rows.
  it('lists each class the server says takes a wait list', () => {
    const facts = cartCapacityFromJudgeDays([
      row({
        class_id: 'interior',
        judge_id: 'alma',
        show_date: '2026-10-10',
        allow_waitlist: true,
      }),
      row({ class_id: 'exterior', allow_waitlist: false }),
    ]);
    expect(facts.waitlistClassIds).toEqual(['interior']);
  });

  it('groups the classes that share a trial limit, and omits a trial with none (MYK9-3672)', () => {
    const facts = cartCapacityFromJudgeDays([
      row({ class_id: 'interior', trial_id: 't1', trial_remaining: 2 }),
      row({ class_id: 'exterior', trial_id: 't1', trial_remaining: 2 }),
      row({ class_id: 'buried', trial_id: 't2', trial_remaining: null }),
    ]);
    expect(facts.trialSpots).toEqual([
      { trialId: 't1', availableSpots: 2, classIds: ['interior', 'exterior'] },
    ]);
  });
});
