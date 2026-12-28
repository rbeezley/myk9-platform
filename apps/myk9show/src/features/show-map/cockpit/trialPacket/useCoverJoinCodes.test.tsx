import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchShowAccessCodes } from '@/components/secretary/fetchShowAccessCodes';

import {
  JOIN_CODE_WAIT_MS,
  joinCodeFor,
  judgesWithoutQr,
  needsJoinCode,
  useCoverJoinCodes,
} from './useCoverJoinCodes';
import type { TrialPacketJudge } from './collateTrialPacket';

vi.mock('@/components/secretary/fetchShowAccessCodes', () => ({ fetchShowAccessCodes: vi.fn() }));
const fetchCodes = vi.mocked(fetchShowAccessCodes);

const judgeRow = (name: string, id: string, passcode: string) => ({
  role: 'judge' as const,
  passcode,
  recoverable: true,
  person_id: id,
  judge_display_name: name,
});

const packetJudge = (
  name: string | null,
  classes: { judgePersonId: string | null; scoresOnPaper?: boolean | null }[]
) =>
  ({
    judgeName: name,
    classes: classes.map(item => ({ scoresOnPaper: null, ...item })),
  }) as unknown as TrialPacketJudge;

describe('useCoverJoinCodes (MYK9-3705)', () => {
  // Braces: a returned mock would be run as the teardown.
  beforeEach(() => {
    fetchCodes.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("finds each judge's code by person, never by a shared name", async () => {
    // Two judges share a name and only one code is readable.
    fetchCodes.mockResolvedValue({
      data: [
        { role: 'steward', passcode: 's1111', recoverable: true },
        judgeRow('Sam Lee', 'p-sam', 'j2222'),
      ],
      error: null,
    });
    const { result } = renderHook(() => useCoverJoinCodes('show-1', true));
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).not.toBeNull());
    const codes = result.current!;

    const own = packetJudge('Sam Lee', [{ judgePersonId: 'p-sam' }]);
    const namesake = packetJudge('Sam Lee', [{ judgePersonId: 'p-other' }]);
    const merged = packetJudge('Sam Lee', [
      { judgePersonId: 'p-sam' },
      { judgePersonId: 'p-other' },
    ]);
    const unknown = packetJudge('Sam Lee', [{ judgePersonId: 'p-sam' }, { judgePersonId: null }]);
    expect(joinCodeFor(codes, own, true)).toBe('j2222');
    expect(joinCodeFor(codes, namesake, true)).toBeNull();
    expect(joinCodeFor(codes, merged, true)).toBeNull();
    expect(joinCodeFor(codes, unknown, true)).toBeNull();
    expect(judgesWithoutQr(codes, [own, namesake], true)).toEqual(['Sam Lee']);
  });

  it("follows each class's own scoring choice over the show's", () => {
    const codes = new Map([['p-pat', 'j1111']]);
    const onPhone = packetJudge('Pat', [{ judgePersonId: 'p-pat', scoresOnPaper: false }]);
    const onPaper = packetJudge('Pat', [{ judgePersonId: 'p-pat', scoresOnPaper: true }]);
    // Show on paper, this judge's class switched to a phone.
    expect(joinCodeFor(codes, onPhone, false)).toBe('j1111');
    // Show on phones, this judge's class switched to paper: no code, and no note.
    expect(needsJoinCode(onPaper, true)).toBe(false);
    expect(joinCodeFor(codes, onPaper, true)).toBeNull();
    expect(judgesWithoutQr(new Map(), [onPaper], true)).toEqual([]);
    expect(needsJoinCode(packetJudge(null, [{ judgePersonId: null }]), true)).toBe(false);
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

  it('asks for no codes when nothing in the packet is scored on a phone', () => {
    const { result } = renderHook(() => useCoverJoinCodes('show-1', false));
    expect(result.current?.size).toBe(0);
    expect(fetchCodes).not.toHaveBeenCalled();
  });
});
