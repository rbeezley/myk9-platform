import { describe, expect, it } from 'vitest';
import { describeBlockedCheckout, describeCartFullReason } from './cartFullReasonCopy';
import type { CartItemWithDetails } from '@/store/cartStore';
import type { CartFullReason } from './cartCapacitySplit';

const almaDay = { kind: 'judge-day', judgeId: 'alma', showDate: '2026-10-10' } as const;

describe('describeCartFullReason', () => {
  it('names the judge and the day that is full', () => {
    expect(describeCartFullReason(almaDay, new Map([['alma', 'Alma Judge']]))).toBe(
      "Alma Judge's judging day on Saturday, Oct 10 has no spots left right now."
    );
  });

  it('still names the day when the judge name is unknown', () => {
    expect(describeCartFullReason(almaDay)).toBe(
      "One judge's day on Saturday, Oct 10 has no spots left right now."
    );
  });

  it('says the show when its total entry limit is what is full (MYK9-3355)', () => {
    expect(describeCartFullReason({ kind: 'show', spotsLeft: 0 })).toBe(
      'This show has no entry spots left right now.'
    );
  });

  it("says how many of the show's spots are left when the cart has more lines (MYK9-3355)", () => {
    expect(describeCartFullReason({ kind: 'show', spotsLeft: 2, takenByCart: true })).toBe(
      'This show has only 2 entry spots left right now, and earlier entries in your cart take them.'
    );
    const blocked = [{ id: 'b', class: { name: 'Buried' } }] as unknown as Parameters<
      typeof describeBlockedCheckout
    >[0];
    expect(
      describeBlockedCheckout(
        blocked,
        new Map([['b', { kind: 'show', spotsLeft: 1, takenByCart: true } as const]])
      )
    ).toBe(
      'Buried: This show has only 1 entry spot left right now, and earlier entries in your cart take it. Remove it to continue.'
    );
    expect(
      describeBlockedCheckout(
        blocked,
        new Map([['b', { kind: 'class', takenByCart: true } as const]])
      )
    ).toBe(
      "Buried: Earlier entries in your cart take this class's last spots right now. Remove it to continue."
    );
  });

  it('says the class when the class limit is what is full', () => {
    expect(describeCartFullReason({ kind: 'class' })).toBe(
      'This class has no spots left right now.'
    );
  });
});

describe('describeBlockedCheckout', () => {
  const blocked = (id: string, name: string) =>
    ({ id, class: { name } }) as unknown as CartItemWithDetails;

  it('lists each blocked line with what is full, then the action', () => {
    expect(
      describeBlockedCheckout(
        [blocked('a', 'Interior Novice A'), blocked('b', 'Buried Novice A')],
        new Map<string, CartFullReason>([
          ['a', almaDay],
          ['b', { kind: 'class' }],
        ]),
        new Map([['alma', 'Alma Judge']])
      )
    ).toBe(
      "Interior Novice A: Alma Judge's judging day on Saturday, Oct 10 has no spots left right now. " +
        'Buried Novice A: This class has no spots left right now. ' +
        'They are not accepting waitlist entries. Remove them to continue.'
    );
  });
});

describe('a full trial (MYK9-3672)', () => {
  const names = new Map([['t1', 'Saturday Trial 1']]);

  it('names the trial, or says "This trial" when its name is not loaded', () => {
    const reason = { kind: 'trial', trialId: 't1', spotsLeft: 0 } as const;
    expect(describeCartFullReason(reason, undefined, names)).toBe(
      'Saturday Trial 1 is full right now.'
    );
    expect(describeCartFullReason(reason)).toBe('This trial is full right now.');
  });

  it('says how many spots the cart itself used up', () => {
    expect(
      describeCartFullReason(
        { kind: 'trial', trialId: 't1', spotsLeft: 1, takenByCart: true },
        undefined,
        names
      )
    ).toBe(
      'Saturday Trial 1 has only 1 entry spot left right now, and earlier entries in your cart take it.'
    );
  });
});
