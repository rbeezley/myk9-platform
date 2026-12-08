/**
 * MYK9-2884: "Merge with another person…" is offered to site admins only (owner decision D1),
 * on a live record, and is unavailable on the admin's own record.
 */
import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useMergePersonAction } from './useMergePersonAction';

const input = { personId: 'p1', isSiteAdmin: true, isRemoved: false, isCurrentUser: false };

describe('useMergePersonAction', () => {
  it('offers the action and its sheet to a site admin on a live record', () => {
    const { result } = renderHook(() => useMergePersonAction(input));
    expect(result.current.actions.map(a => [a.id, a.label, a.icon, a.disabledReason])).toEqual([
      ['merge', 'Merge with another person…', 'merge', undefined],
    ]);
    expect(result.current.sheet).not.toBeNull();
  });

  it('offers nothing to anyone else, or on a removed record', () => {
    for (const change of [{ isSiteAdmin: false }, { isRemoved: true }]) {
      const { result } = renderHook(() => useMergePersonAction({ ...input, ...change }));
      expect(result.current.actions).toEqual([]);
      expect(result.current.sheet).toBeNull();
    }
  });

  it("is unavailable on the admin's own record, with the reason", () => {
    const { result } = renderHook(() => useMergePersonAction({ ...input, isCurrentUser: true }));
    expect(result.current.actions[0].disabledReason).toBe(
      'Another site admin must merge your own record'
    );
  });
});
