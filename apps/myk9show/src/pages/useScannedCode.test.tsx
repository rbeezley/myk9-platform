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

  const named = (judgeName: string): ValidatePasscodeResult => ({
    ok: true,
    role: 'judge',
    showId: 's1',
    showName: 'Spring',
    judgeName,
    sessionStamped: false,
  });

  it('offers Try again after a pause for too many tries, and shuts only on a bad code', async () => {
    lookup.mockResolvedValueOnce({ ok: false, kind: 'rate_limited', message: 'Wait.' });
    lookup.mockResolvedValueOnce({ ok: false, kind: 'invalid', message: 'Wrong.' });
    const { result } = renderHook(() => useScannedCode('j4x8p'));
    await act(async () => {});
    expect(result.current.gate).toBe('retry');

    await act(async () => result.current.retry());
    expect(result.current.gate).toBe('shut');
  });

  it('ignores the answer to a try that Try again replaced', async () => {
    vi.useFakeTimers();
    const answers: ((result: ValidatePasscodeResult) => void)[] = [];
    lookup.mockImplementation(() => new Promise(resolve => answers.push(resolve)));
    const { result } = renderHook(() => useScannedCode('j4x8p'));
    act(() => void vi.advanceTimersByTime(SCAN_LOOKUP_WAIT_MS));
    act(() => result.current.retry());

    await act(async () => answers[1]!(named('Pat Morgan')));
    await act(async () => answers[0]!({ ok: false, kind: 'error', message: 'Late.' }));

    expect(result.current.judge?.name).toBe('Pat Morgan');
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it('gates nothing when there is no scanned code', () => {
    const { result } = renderHook(() => useScannedCode(null));
    expect(result.current.gate).toBe('open');
    expect(lookup).not.toHaveBeenCalled();
  });
});
