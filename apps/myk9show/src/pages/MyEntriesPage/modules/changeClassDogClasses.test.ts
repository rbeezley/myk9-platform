import { describe, expect, it } from 'vitest';
import { classIdsHeldForChange } from './changeClassRow';

describe('classIdsHeldForChange (MYK9-3749)', () => {
  it('leaves out a class whose offer ran out, unless a live row holds it too', () => {
    expect([
      ...classIdsHeldForChange([
        { classId: 'live' },
        { classId: 'lapsed', isLapsedOffer: true },
        { classId: 'both', isLapsedOffer: true },
        { classId: 'both' },
        {},
      ]),
    ]).toEqual(['live', 'both']);
  });
});
