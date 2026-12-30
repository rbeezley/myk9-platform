// apps/myk9show/src/pages/scoring/hooks/usePaperScoring.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { firstScorableEntryId, resolveOnScreenEntryId, usePaperScoring } from './usePaperScoring';
import type { ScoringEntry } from '../types';
import type { PaperResult } from '../paper-scoring-types';
import { SCORE_DETAIL_CLEAR_FIELDS } from '@/services/replication/scoreResetFields';
import { ScoreChangedError, scoreStamp } from '../scoreStamp';

// Mock the replicated table
// `currentRow` is the row `updateEntryWith` hands its builder (the hydrated row
// the real table writes against); the builder's payload lands in `updateEntry`.
vi.mock('@/services/replication/ReplicatedEntriesTable', () => {
  const table = {
    updateEntry: vi.fn().mockResolvedValue(undefined),
    currentRow: vi.fn().mockReturnValue({}),
    updateEntryWith: vi.fn(),
  };
  table.updateEntryWith.mockImplementation(
    async (
      id: string,
      build: (row: Record<string, unknown>) => Record<string, unknown>,
      assertStored?: (stored: unknown) => void
    ) => {
      const updates = build(table.currentRow(id));
      assertStored?.(table.currentRow(id));
      return table.updateEntry(id, updates);
    }
  );
  return { replicatedEntriesTable: table };
});

type PaperScoring = ReturnType<typeof usePaperScoring>;

function makeEntry(overrides: Partial<ScoringEntry> = {}): ScoringEntry {
  return {
    id: 1,
    entryId: 'entry-1',
    classId: 'class-1',
    dogId: 'dog-1',
    callName: 'Buddy',
    handler: 'Smith',
    breed: 'Lab',
    armband: 101,
    status: 'pending',
    inRing: false,
    isScored: false,
    exhibitorOrder: 1,
    ...overrides,
  };
}

const entries: ScoringEntry[] = [
  makeEntry({ entryId: 'e1', exhibitorOrder: 1 }),
  makeEntry({ entryId: 'e2', exhibitorOrder: 2, armband: 102 }),
  makeEntry({ entryId: 'e3', exhibitorOrder: 3, armband: 103, isScored: true, status: 'scored' }),
];

describe('usePaperScoring', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    localStorage.clear();
    const { replicatedEntriesTable } =
      await import('@/services/replication/ReplicatedEntriesTable');
    // A test's stored row must not reach the next one under a shuffled order.
    const table = replicatedEntriesTable as unknown as { currentRow: ReturnType<typeof vi.fn> };
    table.currentRow.mockReturnValue({});
  });

  it('opens on the first scorable dog', () => {
    const { result } = renderHook(() => usePaperScoring(entries, 'user-1'));
    expect(result.current.onScreenEntryId).toBe('e1');
  });

  it('a saved dog stays on screen', async () => {
    const { result } = renderHook(() => usePaperScoring(entries, 'user-1'));
    act(() => result.current.selectEntry('e2'));
    await act(() => result.current.saveEntry('e2', 'Q', '4231', 0));
    expect(result.current.onScreenEntryId).toBe('e2');
  });

  it('a cleared dog stays on screen', async () => {
    const { result } = renderHook(() => usePaperScoring(entries, 'user-1'));
    await act(() => result.current.clearEntry('e3'));
    expect(result.current.onScreenEntryId).toBe('e3');
  });

  describe('resolveOnScreenEntryId (MYK9-1130)', () => {
    const sorted = [entries[0]!, entries[1]!, entries[2]!];

    it('shows the requested dog while it is listed', () => {
      expect(resolveOnScreenEntryId(sorted, 'e3', 'sequential')).toBe('e3');
      expect(resolveOnScreenEntryId(sorted, 'e3', 'split')).toBe('e3');
    });

    it('moves to the first scorable dog when the requested one leaves', () => {
      const withoutE1 = [entries[1]!, entries[2]!];
      expect(resolveOnScreenEntryId(withoutE1, 'e1', 'sequential')).toBe('e2');
      expect(resolveOnScreenEntryId(withoutE1, 'e1', 'split')).toBe('e2');
    });

    it('shows nothing for an empty class, and the first scorable dog once it refills', () => {
      expect(resolveOnScreenEntryId([], 'e1', 'sequential')).toBeNull();
      expect(resolveOnScreenEntryId([], undefined, 'split')).toBeNull();
      expect(resolveOnScreenEntryId([entries[1]!], 'e1', 'sequential')).toBe('e2');
    });

    it('a closed list panel shows nothing; card mode always shows a dog', () => {
      expect(resolveOnScreenEntryId(sorted, null, 'split')).toBeNull();
      expect(resolveOnScreenEntryId(sorted, null, 'sequential')).toBe('e1');
    });

    it('falls back to the first dog when every dog is scored', () => {
      const allScored = sorted.map(e => ({ ...e, isScored: true }));
      expect(firstScorableEntryId(allScored)).toBe('e1');
    });
  });

  it('opens in list mode when nothing is saved', () => {
    const { result } = renderHook(() => usePaperScoring(entries, 'user-1'));
    expect(result.current.mode).toBe('split');
  });

  // MYK9-1906: the saved List / Card choice is restored, per user.
  it('restores the saved view mode, for that user only', () => {
    localStorage.setItem('paper-scoring-mode:user-1', 'sequential');
    expect(renderHook(() => usePaperScoring(entries, 'user-1')).result.current.mode).toBe(
      'sequential'
    );
    expect(renderHook(() => usePaperScoring(entries, 'user-2')).result.current.mode).toBe('split');
  });

  it('ignores a saved value that is not a view mode, and storage that throws', () => {
    localStorage.setItem('paper-scoring-mode:user-1', 'bogus');
    expect(renderHook(() => usePaperScoring(entries, 'user-1')).result.current.mode).toBe('split');
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    try {
      expect(renderHook(() => usePaperScoring(entries, 'user-1')).result.current.mode).toBe(
        'split'
      );
    } finally {
      getItem.mockRestore();
    }
  });

  it('setMode saves the choice', () => {
    const { result } = renderHook(() => usePaperScoring(entries, 'user-1'));
    act(() => result.current.setMode('sequential'));
    expect(localStorage.getItem('paper-scoring-mode:user-1')).toBe('sequential');
  });

  it('selectEntry puts that dog on screen', () => {
    const { result } = renderHook(() => usePaperScoring(entries, 'user-1'));
    act(() => result.current.selectEntry('e2'));
    expect(result.current.onScreenEntryId).toBe('e2');
  });

  it('nextUnscored returns first pending entry by exhibitorOrder', () => {
    const { result } = renderHook(() => usePaperScoring(entries, 'user-1'));
    expect(result.current.nextUnscored()).toBe('e1');
  });

  it('nextUnscored skips scored entries', () => {
    const allScored = entries.map(e => ({ ...e, isScored: true, status: 'scored' as const }));
    const { result } = renderHook(() => usePaperScoring(allScored, 'user-1'));
    expect(result.current.nextUnscored()).toBeNull();
  });

  it('saveEntry calls updateEntry with correct fields for Q result', async () => {
    const { replicatedEntriesTable } =
      await import('@/services/replication/ReplicatedEntriesTable');
    const { result } = renderHook(() => usePaperScoring(entries, 'user-1'));
    await act(() => result.current.saveEntry('e1', 'Q', '12345', 0));
    expect(replicatedEntriesTable.updateEntry).toHaveBeenCalledWith(
      'e1',
      expect.objectContaining({
        result_status: 'qualified',
        resultStatus: 'qualified',
        disqualification_reason: null,
        search_time_seconds: 83.45,
        searchTimeSeconds: 83.45,
        total_faults: 0,
        totalFaults: 0,
        is_scored: true,
        isScored: true,
        scoring_completed_at: expect.any(String),
        scoringCompletedAt: expect.any(String),
        checkInStatus: 'completed',
        check_in_status: 'completed',
      })
    );
  });

  it('saveEntry over an unscored row clears any leftover detail (MYK9-2084)', async () => {
    const { replicatedEntriesTable } =
      await import('@/services/replication/ReplicatedEntriesTable');
    const { result } = renderHook(() => usePaperScoring(entries, 'user-1'));
    await act(() => result.current.saveEntry('e1', 'Q', '12345', 2));
    expect(replicatedEntriesTable.updateEntry).toHaveBeenCalledWith(
      'e1',
      expect.objectContaining({
        area1_time_seconds: null,
        area2_time_seconds: null,
        area3_time_seconds: null,
        area4_time_seconds: null,
        area5_time_seconds: null,
        element_time_seconds: null,
        total_correct_finds: null,
        total_incorrect_finds: null,
        no_finish_count: null,
        points_earned: null,
        result_status: 'qualified',
        search_time_seconds: 83.45,
        total_faults: 2,
      })
    );
  });

  describe('a correction of a scored run keeps its detail (MYK9-3789)', () => {
    const DETAIL_KEYS = Object.keys(SCORE_DETAIL_CLEAR_FIELDS);

    async function correct(
      timeDigits: string,
      isOneArea = false,
      result: PaperResult = 'NQ',
      row: Record<string, unknown> = {}
    ) {
      const { replicatedEntriesTable } =
        await import('@/services/replication/ReplicatedEntriesTable');
      const table = replicatedEntriesTable as unknown as {
        currentRow: ReturnType<typeof vi.fn>;
        updateEntry: ReturnType<typeof vi.fn>;
      };
      table.currentRow.mockReturnValue({
        is_scored: true,
        result_status: 'qualified',
        search_time_seconds: 83.45,
        area1_time_seconds: 40,
        area2_time_seconds: 43.45,
        total_correct_finds: 3,
        ...row,
      });
      const timeRule = { required: true, areaLimitSeconds: [60, 42, 60] };
      const { result: hook } = renderHook(() =>
        usePaperScoring(entries, 'user-1', { isOneArea, timeRule })
      );
      await act(() => hook.current.saveEntry('e3', result, timeDigits, 1));
      return table.updateEntry.mock.calls[0]![1] as Record<string, unknown>;
    }

    it('writes no detail column when the total is unchanged', async () => {
      const payload = await correct('12345');
      expect(DETAIL_KEYS.filter(key => key in payload)).toEqual([]);
      expect(payload).toMatchObject({ result_status: 'nq', total_faults: 1 });
    });

    it('clears only the area times when the total changes', async () => {
      const payload = await correct('13000');
      expect(DETAIL_KEYS.filter(key => key in payload)).toEqual([
        'area1_time_seconds',
        'area2_time_seconds',
        'area3_time_seconds',
        'area4_time_seconds',
        'area5_time_seconds',
      ]);
      expect(payload).toMatchObject({ area1_time_seconds: null, search_time_seconds: 90 });
    });

    it('clears everything when the correction is Absent', async () => {
      const payload = await correct('', false, 'ABS');
      expect(payload).toMatchObject(SCORE_DETAIL_CLEAR_FIELDS as Record<string, unknown>);
    });

    it('refuses a Qualified over a kept area time, and writes nothing', async () => {
      await expect(correct('12345', false, 'Q', { result_status: 'nq' })).rejects.toThrow(
        /Area 2 time 0:43\.45 is over the 0:42(\.00)? limit/
      );
      const { replicatedEntriesTable } =
        await import('@/services/replication/ReplicatedEntriesTable');
      expect(replicatedEntriesTable.updateEntry).not.toHaveBeenCalled();
    });

    it('does not re-check a run that was already Qualified', async () => {
      await expect(correct('12345', false, 'Q')).resolves.toMatchObject({
        result_status: 'qualified',
      });
    });

    it('sends area 1 as the new total on a one-area class', async () => {
      expect(await correct('13000', true)).toMatchObject({ area1_time_seconds: 90 });
    });

    // A class cut from two areas to one: area 1 must not become the total beside area 2.
    it('keeps a dropped area breakdown when the total is unchanged on a one-area class', async () => {
      const payload = await correct('12345', true);
      expect(DETAIL_KEYS.filter(key => key in payload)).toEqual([]);
    });

    it('holds a dropped area time to its limit on a one-area class', async () => {
      await expect(correct('12345', true, 'Q', { result_status: 'nq' })).rejects.toThrow(
        /Area 2 time/
      );
    });
  });

  describe('area 1 on a one-area class (MYK9-2111)', () => {
    async function save(isOneArea: boolean, result: 'Q' | 'NQ') {
      const { replicatedEntriesTable } =
        await import('@/services/replication/ReplicatedEntriesTable');
      const { result: hook } = renderHook(() => usePaperScoring(entries, 'user-1', { isOneArea }));
      await act(() => hook.current.saveEntry('e1', result, '10203', 0));
      return replicatedEntriesTable.updateEntry;
    }

    it('a Q save on a one-area class sends area 1 equal to the total', async () => {
      expect(await save(true, 'Q')).toHaveBeenCalledWith(
        'e1',
        expect.objectContaining({ search_time_seconds: 62.03, area1_time_seconds: 62.03 })
      );
    });

    it('an NQ save on a one-area class sends area 1 equal to the total', async () => {
      expect(await save(true, 'NQ')).toHaveBeenCalledWith(
        'e1',
        expect.objectContaining({ search_time_seconds: 62.03, area1_time_seconds: 62.03 })
      );
    });

    it('a Q save on a multi-area class sends area 1 as null', async () => {
      expect(await save(false, 'Q')).toHaveBeenCalledWith(
        'e1',
        expect.objectContaining({ area1_time_seconds: null })
      );
    });
  });

  it('saveEntry writes 0 seconds for empty time on NQ', async () => {
    const { replicatedEntriesTable } =
      await import('@/services/replication/ReplicatedEntriesTable');
    const { result } = renderHook(() => usePaperScoring(entries, 'user-1'));
    await act(() => result.current.saveEntry('e1', 'NQ', '', 0));
    expect(replicatedEntriesTable.updateEntry).toHaveBeenCalledWith(
      'e1',
      expect.objectContaining({
        result_status: 'nq',
        search_time_seconds: 0,
      })
    );
  });

  it('saveEntry writes reasons for NQ and EX', async () => {
    const { replicatedEntriesTable } =
      await import('@/services/replication/ReplicatedEntriesTable');
    const { result } = renderHook(() => usePaperScoring(entries, 'user-1'));

    await act(() => result.current.saveEntry('e1', 'NQ', '', 0, 'Incorrect Call'));
    expect(replicatedEntriesTable.updateEntry).toHaveBeenLastCalledWith(
      'e1',
      expect.objectContaining({
        result_status: 'nq',
        disqualification_reason: 'Incorrect Call',
      })
    );

    await act(() => result.current.saveEntry('e2', 'EX', '', 0, 'Handler Request'));
    expect(replicatedEntriesTable.updateEntry).toHaveBeenLastCalledWith(
      'e2',
      expect.objectContaining({
        result_status: 'excused',
        disqualification_reason: 'Handler Request',
      })
    );
  });

  it('saveEntry writes a DQ as disqualified with its reason, apart from excused', async () => {
    const { replicatedEntriesTable } =
      await import('@/services/replication/ReplicatedEntriesTable');
    const { result } = renderHook(() => usePaperScoring(entries, 'user-1'));

    await act(() => result.current.saveEntry('e1', 'DQ', '', 0, '  Bit the handler  '));
    expect(replicatedEntriesTable.updateEntry).toHaveBeenLastCalledWith(
      'e1',
      expect.objectContaining({
        result_status: 'disqualified',
        resultStatus: 'disqualified',
        disqualification_reason: 'Bit the handler',
        is_scored: true,
      })
    );
  });

  it('saveEntry writes the lowercase DB enum for ABS and EX', async () => {
    const { replicatedEntriesTable } =
      await import('@/services/replication/ReplicatedEntriesTable');
    const { result } = renderHook(() => usePaperScoring(entries, 'user-1'));

    await act(() => result.current.saveEntry('e1', 'ABS', '', 0));
    expect(replicatedEntriesTable.updateEntry).toHaveBeenLastCalledWith(
      'e1',
      expect.objectContaining({ result_status: 'absent', resultStatus: 'absent' })
    );

    await act(() => result.current.saveEntry('e2', 'EX', '', 0));
    expect(replicatedEntriesTable.updateEntry).toHaveBeenLastCalledWith(
      'e2',
      expect.objectContaining({ result_status: 'excused', resultStatus: 'excused' })
    );
  });

  it('clearEntry resets a dog to no result', async () => {
    const { replicatedEntriesTable } =
      await import('@/services/replication/ReplicatedEntriesTable');
    const { result } = renderHook(() => usePaperScoring(entries, 'user-1'));

    await act(() => result.current.clearEntry('e1'));

    expect(replicatedEntriesTable.updateEntry).toHaveBeenCalledWith(
      'e1',
      expect.objectContaining({
        result_status: 'pending',
        resultStatus: 'pending',
        is_scored: false,
        isScored: false,
        search_time_seconds: 0,
        searchTimeSeconds: 0,
        total_faults: 0,
        totalFaults: 0,
        finalPlacement: null,
        scoringCompletedAt: null,
        scoring_completed_at: null,
        disqualification_reason: null,
      })
    );
  });

  it('clearEntry puts a completed dog back to checked-in (MYK9-1737)', async () => {
    const { replicatedEntriesTable } =
      await import('@/services/replication/ReplicatedEntriesTable');
    const table = replicatedEntriesTable as unknown as {
      currentRow: ReturnType<typeof vi.fn>;
    };
    table.currentRow.mockReturnValueOnce({ checkInStatus: 'completed' });
    const { result } = renderHook(() => usePaperScoring(entries, 'user-1'));

    await act(() => result.current.clearEntry('e1'));

    expect(replicatedEntriesTable.updateEntry).toHaveBeenCalledWith(
      'e1',
      expect.objectContaining({
        is_scored: false,
        checkInStatus: 'checked-in',
        check_in_status: 'checked-in',
      })
    );
  });

  // MYK9-3786: a pull always stays; the score saves beside it and the ribbon waits for Put back.
  it('saves the score of a pulled dog without taking the pull off', async () => {
    const { replicatedEntriesTable } =
      await import('@/services/replication/ReplicatedEntriesTable');
    const table = replicatedEntriesTable as unknown as {
      currentRow: ReturnType<typeof vi.fn>;
      updateEntry: ReturnType<typeof vi.fn>;
    };
    table.currentRow.mockReturnValueOnce({ check_in_status: 'pulled' });
    const { result } = renderHook(() => usePaperScoring(entries, 'user-1'));
    act(() => result.current.openScore('e1', scoreStamp({} as never), 1));

    let outcome: { stayedPulled: boolean } | undefined;
    await act(async () => {
      outcome = await result.current.saveEntry('e1', 'Q', '12345', 0);
    });

    expect(table.updateEntry).toHaveBeenCalledWith(
      'e1',
      expect.objectContaining({ is_scored: true })
    );
    const updates = table.updateEntry.mock.calls[0]![1];
    expect(updates).not.toHaveProperty('check_in_status');
    expect(updates).not.toHaveProperty('checkInStatus');
    expect(outcome).toEqual({ stayedPulled: true });
  });

  // MYK9-3761: a paper form only writes over the score it opened.
  describe('a score that changed after the form opened', () => {
    const opened = { result_status: 'qualified', search_time_seconds: 40, total_faults: 0 };
    const corrected = { ...opened, search_time_seconds: 41 };

    async function openOn(row: Record<string, unknown>) {
      const { replicatedEntriesTable } =
        await import('@/services/replication/ReplicatedEntriesTable');
      const table = replicatedEntriesTable as unknown as {
        currentRow: ReturnType<typeof vi.fn>;
        updateEntry: ReturnType<typeof vi.fn>;
      };
      table.currentRow.mockReturnValue(row);
      const { result } = renderHook(() => usePaperScoring(entries, 'user-1'));
      act(() => result.current.openScore('e1', scoreStamp(opened as never)));
      return { result, table };
    }

    it.each([
      ['save', (r: PaperScoring) => r.saveEntry('e1', 'NQ', '', 0, 'Incorrect Call')],
      ['clear', (r: PaperScoring) => r.clearEntry('e1')],
    ])('refuses the %s and writes nothing', async (_, write) => {
      const { result, table } = await openOn(corrected);
      await act(async () => {
        await expect(write(result.current)).rejects.toThrow(ScoreChangedError);
      });
      expect(table.updateEntry).not.toHaveBeenCalled();
    });

    it('saves over an unchanged score, then over its own save', async () => {
      const { result, table } = await openOn(opened);
      await act(() => result.current.saveEntry('e1', 'Q', '12345', 0));
      table.currentRow.mockReturnValue({ ...opened, ...table.updateEntry.mock.calls[0]![1] });
      await act(() => result.current.saveEntry('e1', 'Q', '12346', 0));
      expect(table.updateEntry).toHaveBeenCalledTimes(2);
    });
  });
});
