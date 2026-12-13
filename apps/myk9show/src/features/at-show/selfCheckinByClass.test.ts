/** MYK9-3000: a combined A/B list hides self check-in for a class still being enriched. */
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const replica = vi.hoisted(() => ({
  listener: undefined as undefined | ((rows: unknown[]) => void),
}));
vi.mock('@/services/replication', () => ({
  replicatedClassesTable: {
    subscribe: (listener: (rows: unknown[]) => void) => {
      replica.listener = listener;
      return () => undefined;
    },
  },
}));

import { useSelfCheckinFor } from './selfCheckinByClass';

describe('useSelfCheckinFor', () => {
  it('reads off, pending and unknown classes correctly', () => {
    const { result } = renderHook(() => useSelfCheckinFor(['a', 'b', 'c']));
    act(() =>
      replica.listener?.([
        { id: 'a', selfCheckinEnabled: false },
        { id: 'b', enrichmentPending: true },
        { id: 'c', selfCheckinEnabled: true },
      ])
    );

    expect(result.current('a')).toBe(false);
    expect(result.current('b')).toBe(false);
    expect(result.current('c')).toBe(true);
    expect(result.current('unknown')).toBe(true);
  });
});
