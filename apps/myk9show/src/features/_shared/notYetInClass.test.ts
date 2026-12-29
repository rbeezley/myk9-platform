import { describe, expect, it } from 'vitest';
import { countEntryAccounting, isOnClassRunList, isNotYetInClass } from './entryAccounting';

// MYK9-3733, MYK9-3748: an unpaid offer or a wait-listed entry is not yet a dog of the class.
describe('entries not yet in the class', () => {
  it.each(['pending-payment', 'promotion-expired', 'waitlisted'])(
    'leaves a %s entry off the run list and out of the class count',
    entry_status => {
      expect(isNotYetInClass({ entry_status })).toBe(true);
      expect(isOnClassRunList({ entry_status })).toBe(false);
      expect(
        countEntryAccounting([{ entry_status }, { entry_status: 'confirmed', is_scored: true }])
      ).toEqual({ expected: 1, accounted: 1, isComplete: true });
    }
  );

  it('puts the dog on the list once it is confirmed', () => {
    expect(isOnClassRunList({ entry_status: 'confirmed' })).toBe(true);
  });
});
