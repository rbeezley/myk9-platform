import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { requestScheduler } from '@/services/database/requestScheduler';
import { ENTRY_FORM_HOLD_MS, useHoldBackgroundReads } from './useHoldBackgroundReads';

describe('useHoldBackgroundReads (MYK9-3883)', () => {
  const release = vi.fn();
  let hold: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    release.mockClear();
    hold = vi.spyOn(requestScheduler, 'holdLane').mockReturnValue(release);
  });
  afterEach(() => {
    hold.mockRestore();
  });

  it('holds background reads until the form settles, and only once per visit', () => {
    const { rerender } = renderHook(({ settled }) => useHoldBackgroundReads(settled), {
      initialProps: { settled: false },
    });
    expect(hold).toHaveBeenCalledWith('background', ENTRY_FORM_HOLD_MS);
    expect(release).not.toHaveBeenCalled();
    rerender({ settled: true });
    expect(release).toHaveBeenCalled();
    rerender({ settled: false });
    expect(hold).toHaveBeenCalledTimes(1);
  });

  it('releases when the form is left before it settles', () => {
    const { unmount } = renderHook(() => useHoldBackgroundReads(false));
    unmount();
    expect(release).toHaveBeenCalled();
  });
});
