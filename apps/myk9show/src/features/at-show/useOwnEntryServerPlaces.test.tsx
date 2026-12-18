import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useOwnEntryServerPlaces } from './useOwnEntryServerPlaces';

// MYK9-3193: the show reaches the place poll so it can slow down while the live channel is up.
const placesHook = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/queries/useMyEntryQueuePlaces', () => ({
  useMyEntryQueuePlaces: (...args: unknown[]) => {
    placesHook(...args);
    return new Map([['a', { place: 2, claimState: 'live' }]]);
  },
}));

describe('useOwnEntryServerPlaces', () => {
  it('passes the show to the place poll and returns plain numbers', () => {
    const { result } = renderHook(() => useOwnEntryServerPlaces(new Set(['a']), 'show-1'));
    expect(placesHook).toHaveBeenCalledWith(['a'], 'show-1');
    expect(result.current.get('a')).toBe(2);
  });
});
