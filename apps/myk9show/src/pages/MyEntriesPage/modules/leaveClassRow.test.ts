import { describe, it, expect } from 'vitest';
import { canLeaveClass, type LeaveClassRowContext } from './leaveClassRow';

const base: LeaveClassRowContext = {
  kind: 'not-yet-eligible',
  isPastShow: false,
  isShowClosedOut: false,
  unresolved: false,
  hasShowId: true,
};

describe('canLeaveClass', () => {
  it('offers the control on an ordinary upcoming row', () => {
    expect(canLeaveClass(base)).toBe(true);
  });

  it('withholds it from an open wait-list offer, which is paid or declined, not pulled (MYK9-2816)', () => {
    expect(canLeaveClass({ ...base, isOpenWaitlistOffer: true })).toBe(false);
  });
});
