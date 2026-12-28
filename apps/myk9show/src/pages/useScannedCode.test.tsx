import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SCAN_LOOKUP_WAIT_MS, useScannedCode } from './useScannedCode';
import { validatePasscode, type ValidatePasscodeResult } from './validatePasscode';

vi.mock('./validatePasscode', () => ({ validatePasscode: vi.fn() }));
const lookup = vi.mocked(validatePasscode);

describe('useScannedCode (MYK9-3705)', () => {
  afterEach(() => {
    vi.useRealTimers();
    lookup.mockReset();
  });

  it('stays shut to a join while a slow lookup runs, and still names a late answer', async () => {
    vi.useFakeTimers();
    let answer: (result: ValidatePasscodeResult) => void = () => {};
    lookup.mockReturnValue(new Promise(resolve => (answer = resolve)));
    const { result } = renderHook(() => useScannedCode('j4x8p'));
    expect(result.current.gate).toBe('wait');

    act(() => void vi.advanceTimersByTime(SCAN_LOOKUP_WAIT_MS));
    expect(result.current.gate).toBe('retry');

    await act(async () => {
      answer({
        ok: true,
        role: 'judge',
        showId: 's1',
        showName: 'Spring',
        judgeName: 'Pat Morgan',
        sessionStamped: false,
      });
    });
    expect(result.current.gate).toBe('open');
    expect(result.current.judge).toEqual({ name: 'Pat Morgan', showName: 'Spring' });
  });

  it('gates nothing when there is no scanned code', () => {
    const { result } = renderHook(() => useScannedCode(null));
    expect(result.current.gate).toBe('open');
    expect(lookup).not.toHaveBeenCalled();
  });
});
