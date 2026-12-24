import { describe, it, expect } from 'vitest';
import { resolveWaitlistSurface, type WaitlistSurfaceInput } from './waitlistSurface';

/** MYK9-417's reproduction, as data: one `waitlist_entries` row, no entry row. */
function surface(overrides: Partial<WaitlistSurfaceInput> = {}) {
  return resolveWaitlistSurface({
    displayedPositionCount: 1,
    isLoadingPositions: false,
    isScoped: false,
    ...overrides,
  });
}

describe('resolveWaitlistSurface', () => {
  it('shows a position the entries table cannot see, and no empty state over it', () => {
    const result = surface();
    expect(result.showPositions).toBe(true);
    expect(result.allowEmptyState).toBe(false);
  });

  it('allows the empty state only when there are no positions', () => {
    const result = surface({ displayedPositionCount: 0 });
    expect(result.showPositions).toBe(false);
    expect(result.hasPositions).toBe(false);
    expect(result.allowEmptyState).toBe(true);
  });

  it('keeps the section up while the positions query is still in flight', () => {
    // A settled zero and an unsettled unknown are different states.
    const result = surface({ displayedPositionCount: 0, isLoadingPositions: true });
    expect(result.showPositions).toBe(true);
    expect(result.allowEmptyState).toBe(false);
  });

  it('leaves positions out of a My Payments receipt scope but still reports standing', () => {
    // `?showId=&entryIds=` names entry rows; a position is not one of them.
    const result = surface({ isScoped: true });
    expect(result.showPositions).toBe(false);
    expect(result.hasPositions).toBe(true);
  });
});
