import { describe, expect, it } from 'vitest';
import { offeredColumns } from '../offeredColumns';
import type { GeneratedPremium } from '@/types/premium-types';

const trials = (classes: { element: string; level: string; name?: string }[]) =>
  [{ classes }] as unknown as GeneratedPremium['trials'];

describe('offeredColumns (MYK9-3399)', () => {
  it('states the levels once when every element shares them', () => {
    const offered = offeredColumns(
      trials([
        { element: 'Container', level: 'Novice' },
        { element: 'Container', level: 'Master' },
        { element: 'Buried', level: 'Novice' },
        { element: 'Buried', level: 'Master' },
      ])
    );
    expect(offered.shared).toBe('Novice and Master');
  });

  it('keeps each element with its own levels when they differ', () => {
    const offered = offeredColumns(
      trials([
        { element: 'Container', level: 'Novice' },
        { element: 'Buried', level: 'Master' },
      ])
    );
    expect(offered.shared).toBeNull();
    expect(offered.columns).toEqual([
      { element: 'Container', levels: 'Novice' },
      { element: 'Buried', levels: 'Master' },
    ]);
  });

  it('names a class that has no element', () => {
    const offered = offeredColumns(trials([{ element: '', level: '', name: 'Detective' }]));
    expect(offered.also).toEqual(['Detective']);
    expect(offered.columns).toEqual([]);
  });

  it('is empty with no trials', () => {
    expect(offeredColumns(undefined)).toEqual({ columns: [], shared: null, also: [] });
  });
});
