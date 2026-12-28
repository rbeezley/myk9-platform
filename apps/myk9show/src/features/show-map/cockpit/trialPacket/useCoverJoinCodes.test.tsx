import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchShowAccessCodes } from '@/components/secretary/fetchShowAccessCodes';

import type { TrialPacketJudge } from './collateTrialPacket';
import { planCoverCodes } from './coverCodes';
import { JOIN_CODE_WAIT_MS, useCoverJoinCodes } from './useCoverJoinCodes';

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
    key: name?.toLowerCase() ?? 'no-judge',
    judgeName: name,
    classes: classes.map(item =>
      'scoresOnPaper' in item ? item : { scoresOnPaper: null, ...item }
    ),
  }) as unknown as TrialPacketJudge;

const ROWS = [
  judgeRow('Sam  Lee', 'p-sam', 'j2222'),
  { role: 'steward' as const, passcode: 's1111', recoverable: true },
];
const sam = packetJudge('Sam Lee', [{ judgePersonId: 'p-sam' }]);
const planFor = (judge: TrialPacketJudge, show: boolean | undefined = true) =>
  planCoverCodes([judge], ROWS, show);

describe('planCoverCodes (MYK9-3705)', () => {
  it("gives a judge their own code, matched by person and the cover's name", () => {
    expect([...planFor(sam).codes]).toEqual([['sam lee', 'j2222']]);
  });

  it.each([
    ['a namesake with another person id', [{ judgePersonId: 'p-other' }]],
    ['a packet two people share', [{ judgePersonId: 'p-sam' }, { judgePersonId: 'p-other' }]],
    ['a class with no known assignment', [{ judgePersonId: 'p-sam' }, { judgePersonId: null }]],
  ])('gives no code to %s', (_case, classes) => {
    const plan = planFor(packetJudge('Sam Lee', classes));
    expect(plan.codes.size).toBe(0);
    expect(plan.missing).toEqual(['Sam Lee']);
  });

  it("never puts a code under another person's name", () => {
    const plan = planFor(packetJudge('Former Judge', [{ judgePersonId: 'p-sam' }]));
    expect(plan.codes.size).toBe(0);
  });

  it("follows each class's choice over the show's, and needs a known yes", () => {
    const onPhone = packetJudge('Sam Lee', [{ judgePersonId: 'p-sam', scoresOnPaper: false }]);
    const onPaper = packetJudge('Sam Lee', [{ judgePersonId: 'p-sam', scoresOnPaper: true }]);
    expect(planFor(onPhone, false).codes.size).toBe(1);
    for (const plan of [
      planFor(onPaper),
      planFor(sam, false),
      planCoverCodes([sam], ROWS, undefined),
    ]) {
      expect(plan.codes.size).toBe(0);
      expect(plan.missing).toEqual([]);
    }
    expect(planFor(packetJudge(null, [{ judgePersonId: null }])).missing).toEqual([]);
  });
});

describe('planCoverCodes with a read that left the scoring choice out (MYK9-3705)', () => {
  const unread = { judgePersonId: 'p-sam', scoresOnPaper: undefined };

  it('gives no code, and says whose', () => {
    const plan = planFor(packetJudge('Sam Lee', [unread]));
    expect(plan.codes.size).toBe(0);
    expect(plan.missing).toEqual(['Sam Lee']);
  });

  it('still gives the code when another class is known to be on a phone', () => {
    const phone = { judgePersonId: 'p-sam', scoresOnPaper: false };
    expect(planFor(packetJudge('Sam Lee', [unread, phone])).codes.size).toBe(1);
  });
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

  const hook = (show: boolean | undefined = true) =>
    renderHook(({ setting }) => useCoverJoinCodes('show-1', [sam], setting), {
      initialProps: { setting: show },
    });

  it('waits for the codes, then keeps the same value until a cover would change', async () => {
    fetchCodes.mockResolvedValue({ data: ROWS, error: null });
    const { result, rerender } = hook();
    expect(result.current.codes).toBeNull();
    await waitFor(() => expect(result.current.codes?.get('sam lee')).toBe('j2222'));

    const first = result.current.codes;
    rerender({ setting: true });
    expect(result.current.codes).toBe(first);
    rerender({ setting: false });
    expect(result.current.codes).not.toBe(first);
    expect(result.current.codes?.size).toBe(0);
  });

  it('gives no codes, and says whose, when they are refused', async () => {
    fetchCodes.mockResolvedValue({ data: null, error: { message: 'no' } });
    const { result } = hook();
    await waitFor(() => expect(result.current.codes?.size).toBe(0));
    expect(result.current.missing).toEqual(['Sam Lee']);
  });

  it('does not ask while offline', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { result } = hook();
    expect(result.current.codes?.size).toBe(0);
    expect(fetchCodes).not.toHaveBeenCalled();
  });

  it('stops waiting on a connection that never answers', () => {
    vi.useFakeTimers();
    fetchCodes.mockReturnValue(new Promise(() => {}));
    const { result } = hook();
    expect(result.current.codes).toBeNull();
    act(() => void vi.advanceTimersByTime(JOIN_CODE_WAIT_MS));
    expect(result.current.codes?.size).toBe(0);
  });

  it('keeps the packet without codes when they arrive after it stopped waiting', async () => {
    vi.useFakeTimers();
    let answer: (value: { data: typeof ROWS; error: null }) => void = () => {};
    fetchCodes.mockReturnValue(new Promise(resolve => (answer = resolve)) as never);
    const { result } = hook();
    act(() => void vi.advanceTimersByTime(JOIN_CODE_WAIT_MS));
    const printed = result.current.codes;

    vi.useRealTimers();
    await act(async () => answer({ data: ROWS, error: null }));
    await act(async () => new Promise(resolve => setTimeout(resolve, 50)));

    expect(result.current.codes).toBe(printed);
    expect(result.current.missing).toEqual(['Sam Lee']);
  });

  it('does not restart its wait, or ask again, when a report refresh empties the packet', () => {
    vi.useFakeTimers();
    fetchCodes.mockReturnValue(new Promise(() => {}));
    const { result, rerender } = renderHook(
      ({ judges }) => useCoverJoinCodes('show-1', judges, true),
      { initialProps: { judges: [sam] } }
    );
    act(() => void vi.advanceTimersByTime(JOIN_CODE_WAIT_MS - 1_000));
    rerender({ judges: [] });
    rerender({ judges: [sam] });
    act(() => void vi.advanceTimersByTime(1_000));

    expect(result.current.codes?.size).toBe(0);
    expect(fetchCodes).toHaveBeenCalledTimes(1);
  });

  it('asks for no codes when nothing is scored on a phone', () => {
    const { result } = hook(false);
    expect(result.current.codes?.size).toBe(0);
    expect(fetchCodes).not.toHaveBeenCalled();
  });
});
