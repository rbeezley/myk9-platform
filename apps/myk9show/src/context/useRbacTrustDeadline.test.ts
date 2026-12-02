import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_STATE, type RbacState } from './rbacLifecycleState';

const { clearUserCache } = vi.hoisted(() => ({ clearUserCache: vi.fn() }));
vi.mock('@/services/rbac/RBACService', () => ({ rbacService: { clearUserCache } }));

import { useRbacTrustDeadline } from './useRbacTrustDeadline';

const USER = 'user-1';
const NOW = Date.parse('2026-12-02T12:00:00.000Z');

function staffState(trustedUntil: number): RbacState {
  return {
    ...EMPTY_STATE,
    userId: USER,
    loaded: true,
    effectivePermissions: ['dog:read_all'],
    trustedUntil,
  };
}

/** Runs the hook against a held state, applying setState updaters to it. */
function harness(initial: RbacState) {
  const holder = { state: initial };
  const setState = vi.fn((update: RbacState | ((previous: RbacState) => RbacState)) => {
    holder.state = typeof update === 'function' ? update(holder.state) : update;
  });
  const forceRefresh = vi.fn();
  renderHook(() =>
    useRbacTrustDeadline(USER, USER, initial.trustedUntil, setState, { current: forceRefresh })
  );
  return { holder, forceRefresh };
}

describe('useRbacTrustDeadline (MYK9-2667)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.setSystemTime(NOW);
    clearUserCache.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('expires at once when the deadline passed before the effect ran (a suspended device)', () => {
    // The state was built while the grant was valid; the clock moved on before the effect.
    const { holder, forceRefresh } = harness(staffState(NOW - 1_000));

    expect(holder.state.accessExpiredAt).toBe(new Date(NOW - 1_000).toISOString());
    expect(holder.state.effectivePermissions).toEqual([]);
    expect(clearUserCache).toHaveBeenCalledWith(USER);
    expect(forceRefresh).toHaveBeenCalledTimes(1);
  });

  it('waits for a future deadline, then expires', () => {
    const { holder, forceRefresh } = harness(staffState(NOW + 60_000));

    expect(holder.state.accessExpiredAt).toBeNull();
    expect(forceRefresh).not.toHaveBeenCalled();

    vi.advanceTimersByTime(60_000);

    expect(holder.state.accessExpiredAt).toBe(new Date(NOW + 60_000).toISOString());
    expect(forceRefresh).toHaveBeenCalledTimes(1);
  });
});
