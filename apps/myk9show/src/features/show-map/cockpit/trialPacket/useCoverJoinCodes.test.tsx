import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchShowAccessCodes } from '@/components/secretary/fetchShowAccessCodes';

import {
  JOIN_CODE_WAIT_MS,
  joinCodeFor,
  judgesWithoutQr,
  useCoverJoinCodes,
} from './useCoverJoinCodes';

vi.mock('@/components/secretary/fetchShowAccessCodes', () => ({ fetchShowAccessCodes: vi.fn() }));
const fetchCodes = vi.mocked(fetchShowAccessCodes);

const judgeRow = (name: string, passcode: string) => ({
  role: 'judge' as const,
  passcode,
  recoverable: true,
  person_id: passcode,
  judge_display_name: name,
});

describe('useCoverJoinCodes (MYK9-3705)', () => {
  // Braces: a returned mock would be run as the teardown.
  beforeEach(() => {
    fetchCodes.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("finds each judge's code by name, and none for a name two judges share", async () => {
    fetchCodes.mockResolvedValue({
      data: [
        { role: 'steward', passcode: 's1111', recoverable: true },
        judgeRow('Pat  Morgan', 'j1111'),
        judgeRow('Sam Lee', 'j2222'),
        judgeRow('sam lee', 'j3333'),
      ],
      error: null,
    });
    const { result } = renderHook(() => useCoverJoinCodes('show-1', true));

    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(joinCodeFor(result.current!, 'Pat Morgan')).toBe('j1111');
    expect(joinCodeFor(result.current!, 'Sam Lee')).toBeNull();
    expect(joinCodeFor(result.current!, null)).toBeNull();
    expect(
      judgesWithoutQr(result.current, [
        { judgeName: 'Pat Morgan' },
        { judgeName: 'Sam Lee' },
        { judgeName: null },
      ])
    ).toEqual(['Sam Lee']);
  });

  it('gives an empty set when the codes are refused', async () => {
    fetchCodes.mockResolvedValue({ data: null, error: { message: 'no' } });
    const { result } = renderHook(() => useCoverJoinCodes('show-1', true));
    await waitFor(() => expect(result.current?.size).toBe(0));
  });

  it('does not ask while offline', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { result } = renderHook(() => useCoverJoinCodes('show-1', true));
    expect(result.current?.size).toBe(0);
    expect(fetchCodes).not.toHaveBeenCalled();
  });

  it('stops waiting on a connection that never answers', () => {
    vi.useFakeTimers();
    fetchCodes.mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useCoverJoinCodes('show-1', true));
    expect(result.current).toBeNull();
    act(() => void vi.advanceTimersByTime(JOIN_CODE_WAIT_MS));
    expect(result.current?.size).toBe(0);
  });

  it('asks for no codes when judges do not score on devices', () => {
    const { result } = renderHook(() => useCoverJoinCodes('show-1', false));
    expect(result.current?.size).toBe(0);
    expect(fetchCodes).not.toHaveBeenCalled();
  });
});
