import { createDatabaseError } from '@/services/database/databaseError';
import { renderHook, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement } from 'react';
import {
  useJudgeAssignments,
  mapAssignmentRowToJudgeClass,
  mapReplicatedAssignmentToJudgeClass,
  parseScheduledTime,
  JUDGE_ASSIGNMENTS_SELECT,
  type JudgeAssignmentRow,
} from '../useJudgeAssignments';
import type { ReplicatedJudgeAssignment } from '@/services/replication';

// ── Auth context mock ──────────────────────────────────────────────────────────
const mockPersonId = vi.hoisted(() => ({ current: 'person-123' as string | undefined }));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    personId: mockPersonId.current ?? null,
  }),
}));

// ── Replication store mock ───────────────────────────────────────────────────────
const mockGetAll = vi.fn();
const mockClassesGetAll = vi.fn();
const mockEntriesSync = vi.fn();
const mockEntriesGetByShow = vi.fn();
const mockEntriesGetSyncMetadata = vi.fn();
vi.mock('@/services/replication', () => ({
  replicatedJudgeAssignmentsTable: {
    getAll: () => mockGetAll(),
    get getAllOrThrow() {
      return this.getAll;
    },
  },
  replicatedClassesTable: {
    getAll: () => mockClassesGetAll(),
    get getAllOrThrow() {
      return this.getAll;
    },
  },
  replicatedEntriesTable: {
    sync: (...args: unknown[]) => mockEntriesSync(...args),
    getEntriesByShow: (...args: unknown[]) => mockEntriesGetByShow(...args),
    getSyncMetadata: (...args: unknown[]) => mockEntriesGetSyncMetadata(...args),
    getCurrentAuthUserId: async () => 'user-test',
  },
}));

// ── Supabase mock (PostgREST fallback path + fallback helper plumbing) ────────────
const mockIn = vi.fn();
const mockEq = vi.fn(() => ({ in: mockIn }));
const mockSelect = vi.fn(() => ({ eq: mockEq }));
const mockShowsIn = vi.fn();
const mockFrom = vi.fn((table?: string) =>
  table === 'shows' ? { select: () => ({ in: mockShowsIn }) } : { select: mockSelect }
);

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: (table: string) => mockFrom(table),
  },
  logQuery: vi.fn(),
  createDatabaseError,
}));

// ── Helpers ────────────────────────────────────────────────────────────────────
function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return ({ children }: { children: React.ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
}

const makeRow = (overrides: Partial<JudgeAssignmentRow> = {}): JudgeAssignmentRow => ({
  id: 'assignment-1',
  class_id: 'class-1',
  show_id: 'show-1',
  status: 'confirmed',
  classes: {
    id: 'class-1',
    name: 'Interior Novice A',
    element: 'Interior',
    level: 'Novice',
    status: 'upcoming',
    start_time: '09:00:00',
    total_entries_count: 20,
    checked_in_count: 14,
    scored_count: 5,
    trial_id: 'trial-1',
    trials: { id: 'trial-1', date: '2026-06-10', timezone: 'America/Chicago', show_id: 'show-1' },
  },
  ...overrides,
});

const makeReplicated = (
  overrides: Partial<ReplicatedJudgeAssignment> = {}
): ReplicatedJudgeAssignment => ({
  id: 'assignment-1',
  personId: 'person-123',
  showId: 'show-1',
  trialId: 'trial-1',
  classId: 'class-1',
  status: 'confirmed',
  invitedAt: null,
  confirmedAt: null,
  fee: null,
  notes: null,
  className: 'Interior Novice A',
  classElement: 'Interior',
  classLevel: 'Novice',
  classStatus: 'in_progress',
  classStartTime: '09:00:00',
  classRing: null,
  classCheckedInCount: 14,
  classScoredCount: 5,
  classTotalEntries: 20,
  trialDate: '2026-06-10',
  trialTimezone: 'America/Chicago',
  ...overrides,
});

const makeReplicatedEntry = (overrides: Record<string, unknown> = {}) => ({
  id: `entry-${Math.random()}`,
  classId: 'class-1',
  showId: 'show-1',
  checkInStatus: 'not-checked-in',
  isScored: false,
  ...overrides,
});

describe('mapAssignmentRowToJudgeClass (PostgREST shape)', () => {
  it('maps a full row to a JudgeClass including trial timezone', () => {
    const result = mapAssignmentRowToJudgeClass(makeRow());

    expect(result).toEqual({
      id: 'assignment-1',
      showId: 'show-1',
      trialId: 'trial-1',
      classId: 'class-1',
      name: 'Interior Novice A',
      element: 'Interior',
      level: 'Novice',
      trialDate: '2026-06-10',
      trialTimezone: 'America/Chicago',
      // 09:00 CDT (June, UTC-5) resolves to 14:00 UTC — not device-local 09:00.
      scheduledTime: new Date('2026-06-10T14:00:00Z'),
      hasStartTime: true,
      isExpectedStart: false,
      ringNumber: null,
      totalEntries: 20,
      checkedInEntries: 14,
      completedEntries: 5,
      status: 'pending',
    });
  });

  it('defaults a missing trial timezone to America/New_York', () => {
    const row = makeRow();
    row.classes!.trials!.timezone = null;
    expect(mapAssignmentRowToJudgeClass(row)?.trialTimezone).toBe('America/New_York');
  });

  it.each(['', 'Not/AZone'])('defaults a %j trial timezone to America/New_York', timezone => {
    const row = makeRow();
    row.classes!.trials!.timezone = timezone;
    const mapped = mapAssignmentRowToJudgeClass(row);
    expect(mapped?.trialTimezone).toBe('America/New_York');
    expect(Number.isNaN(mapped?.scheduledTime.getTime())).toBe(false);
  });

  it("maps class status 'in_progress' to 'in-progress' and 'completed' through", () => {
    const inProgress = makeRow();
    inProgress.classes!.status = 'in_progress';
    expect(mapAssignmentRowToJudgeClass(inProgress)?.status).toBe('in-progress');

    const done = makeRow();
    done.classes!.status = 'completed';
    expect(mapAssignmentRowToJudgeClass(done)?.status).toBe('completed');
  });

  it("maps 'setup' and null class statuses to 'pending'", () => {
    const setupRow = makeRow();
    setupRow.classes!.status = 'setup';
    expect(mapAssignmentRowToJudgeClass(setupRow)?.status).toBe('pending');

    const nullRow = makeRow();
    nullRow.classes!.status = null;
    expect(mapAssignmentRowToJudgeClass(nullRow)?.status).toBe('pending');
  });

  it('returns null for unjudgeable rows (no class, no trial, cancelled)', () => {
    expect(mapAssignmentRowToJudgeClass(makeRow({ classes: null }))).toBeNull();

    const noTrial = makeRow();
    noTrial.classes!.trials = null;
    expect(mapAssignmentRowToJudgeClass(noTrial)).toBeNull();

    const cancelled = makeRow();
    cancelled.classes!.status = 'cancelled';
    expect(mapAssignmentRowToJudgeClass(cancelled)).toBeNull();
  });

  it('carries the posted ring to the card, and null until it is posted (MYK9-3294)', () => {
    const posted = makeRow();
    posted.classes = { ...posted.classes!, ring: 'Gym' };
    expect(mapAssignmentRowToJudgeClass(posted)?.ringNumber).toBe('Gym');
    expect(mapAssignmentRowToJudgeClass(makeRow())?.ringNumber).toBeNull();
  });

  it('falls back to the trial show_id when the assignment show_id is null', () => {
    expect(mapAssignmentRowToJudgeClass(makeRow({ show_id: null }))?.showId).toBe('show-1');
  });

  it('defaults null entry counts to zero', () => {
    const row = makeRow();
    row.classes!.total_entries_count = null;
    row.classes!.checked_in_count = null;
    row.classes!.scored_count = null;
    const result = mapAssignmentRowToJudgeClass(row);
    expect(result?.totalEntries).toBe(0);
    expect(result?.checkedInEntries).toBe(0);
    expect(result?.completedEntries).toBe(0);
  });

  // Regression for the wizard judge-assignment grain bug: the Show Creation
  // Wizard used to write SHOW-level rows (class_id NULL, classes embed absent),
  // which this class-centric read drops — so wizard-assigned judges saw "No
  // Judging Assignments Yet". The wizard now writes CLASS-level rows. These two
  // cases pin the contract the write side must satisfy.
  describe('wizard judge-assignment grain contract', () => {
    it('surfaces a wizard-shaped CLASS-level assignment (class_id + trial join present)', () => {
      const result = mapAssignmentRowToJudgeClass(makeRow({ class_id: 'class-1' }));
      expect(result).not.toBeNull();
      expect(result?.classId).toBe('class-1');
      expect(result?.trialId).toBe('trial-1');
    });

    it('drops a legacy SHOW-level assignment (class_id null, no class embed)', () => {
      // Exactly the row shape the old wizard/RPC produced.
      const showLevel = makeRow({ class_id: null, classes: null });
      expect(mapAssignmentRowToJudgeClass(showLevel)).toBeNull();
    });
  });
});

describe('mapReplicatedAssignmentToJudgeClass (denormalized replication shape)', () => {
  it('carries the posted ring from the synced class snapshot (MYK9-3294)', () => {
    expect(
      mapReplicatedAssignmentToJudgeClass(makeReplicated({ classRing: 'Ring 2' }))?.ringNumber
    ).toBe('Ring 2');
  });

  it('maps a denormalized assignment to a JudgeClass', () => {
    expect(mapReplicatedAssignmentToJudgeClass(makeReplicated())).toEqual({
      id: 'assignment-1',
      showId: 'show-1',
      trialId: 'trial-1',
      classId: 'class-1',
      name: 'Interior Novice A',
      element: 'Interior',
      level: 'Novice',
      trialDate: '2026-06-10',
      trialTimezone: 'America/Chicago',
      scheduledTime: new Date('2026-06-10T14:00:00Z'),
      hasStartTime: true,
      isExpectedStart: false,
      ringNumber: null,
      totalEntries: 20,
      checkedInEntries: 14,
      completedEntries: 5,
      status: 'in-progress',
    });
  });

  it('returns null when the class/trial snapshot is missing (un-enriched local row)', () => {
    expect(mapReplicatedAssignmentToJudgeClass(makeReplicated({ className: null }))).toBeNull();
    expect(mapReplicatedAssignmentToJudgeClass(makeReplicated({ trialDate: null }))).toBeNull();
    expect(mapReplicatedAssignmentToJudgeClass(makeReplicated({ classId: null }))).toBeNull();
  });

  it('returns null for a cancelled class', () => {
    expect(
      mapReplicatedAssignmentToJudgeClass(makeReplicated({ classStatus: 'cancelled' }))
    ).toBeNull();
  });

  it('defaults a missing trial timezone to America/New_York', () => {
    expect(
      mapReplicatedAssignmentToJudgeClass(makeReplicated({ trialTimezone: null }))?.trialTimezone
    ).toBe('America/New_York');
  });
});

describe('parseScheduledTime', () => {
  it('resolves a Postgres TIME against the trial timezone', () => {
    // 14:30 CDT (June) === 19:30 UTC.
    expect(parseScheduledTime('2026-06-10', '14:30:00', 'America/Chicago')).toEqual(
      new Date('2026-06-10T19:30:00Z')
    );
  });

  it('parses a full ISO timestamp directly (already absolute)', () => {
    expect(parseScheduledTime('2026-06-10', '2026-06-11T08:00:00Z', 'America/Chicago')).toEqual(
      new Date('2026-06-11T08:00:00Z')
    );
  });

  it('falls back to midnight in the trial timezone when start_time is null', () => {
    // Midnight CDT === 05:00 UTC.
    expect(parseScheduledTime('2026-06-10', null, 'America/Chicago')).toEqual(
      new Date('2026-06-10T05:00:00Z')
    );
  });
});

describe('expected start (MYK9-3601)', () => {
  const posted = '2026-06-10T18:30:00+00:00';

  it('wins over the scheduled time in both read shapes', () => {
    const row = makeRow();
    row.classes = { ...row.classes!, revised_expected_start: posted };
    for (const mapped of [
      mapAssignmentRowToJudgeClass(row),
      mapReplicatedAssignmentToJudgeClass(makeReplicated({ classRevisedExpectedStart: posted })),
    ]) {
      expect(mapped?.scheduledTime.toISOString()).toBe('2026-06-10T18:30:00.000Z');
      expect(mapped?.isExpectedStart).toBe(true);
    }
  });

  it("keeps only the clock time, on the trial's date, after the day is moved", () => {
    const mapped = mapReplicatedAssignmentToJudgeClass(
      makeReplicated({ trialDate: '2026-06-11', classRevisedExpectedStart: posted })
    );
    expect(mapped?.scheduledTime.toISOString()).toBe('2026-06-11T18:30:00.000Z');
  });
});

describe('JUDGE_ASSIGNMENTS_SELECT', () => {
  it('pins every column the PostgREST mapper reads, including the trial embed', () => {
    // A typo'd column or broken embed nesting would otherwise pass every test
    // here and 400 only at runtime.
    expect(JUDGE_ASSIGNMENTS_SELECT.replace(/\s+/g, '')).toBe(
      'id,class_id,show_id,status,classes(id,name,element,level,status,start_time,' +
        'revised_expected_start,ring,' +
        'total_entries_count,checked_in_count,scored_count,trial_id,' +
        'trials(id,date,timezone,show_id))'
    );
  });
});

describe('useJudgeAssignments', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockShowsIn.mockReset();
    mockPersonId.current = 'person-123';
    // Default: no class rows replicated → dashboard uses the embedded snapshot.
    mockClassesGetAll.mockResolvedValue([]);
    mockEntriesSync.mockResolvedValue({ success: true });
    mockEntriesGetByShow.mockResolvedValue(
      Array.from({ length: 20 }, (_, index) =>
        makeReplicatedEntry({
          id: `entry-${index}`,
          checkInStatus: index < 14 ? 'checked-in' : 'not-checked-in',
          isScored: index < 5,
        })
      )
    );
    mockEntriesGetSyncMetadata.mockResolvedValue({
      totalRows: 20,
      syncedByAuthUserId: 'user-test',
    });
  });

  it('reads from the replication store first and skips PostgREST when warm', async () => {
    mockGetAll.mockResolvedValueOnce([
      makeReplicated({ id: 'a-mine' }),
      makeReplicated({ id: 'a-other', personId: 'someone-else' }),
      makeReplicated({ id: 'a-pending-invite', status: 'invited' }),
      makeReplicated({ id: 'a-declined', status: 'declined' }),
    ]);

    const { result } = renderHook(() => useJudgeAssignments(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    // Only this judge's confirmed/invited assignments survive.
    expect(result.current.assignments.map(a => a.id).sort()).toEqual([
      'a-mine',
      'a-pending-invite',
    ]);
    expect(mockFrom).not.toHaveBeenCalled();
    expect(result.current.assignments[0]).toMatchObject({
      totalEntries: 20,
      checkedInEntries: 14,
      completedEntries: 5,
      entryCountsAvailable: true,
    });
    expect(result.current.isError).toBe(false);
  });

  it('reports counts unavailable when the show holds one local write but never synced (MYK9-746)', async () => {
    mockGetAll.mockResolvedValueOnce([makeReplicated({ id: 'a-mine' })]);
    mockEntriesSync.mockRejectedValue(new Error('offline'));
    mockEntriesGetByShow.mockResolvedValue([makeReplicatedEntry({ id: 'entry-checked-in' })]);
    mockEntriesGetSyncMetadata.mockResolvedValue({ tableName: 'entries' });

    const { result } = renderHook(() => useJudgeAssignments(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.assignments[0]).toMatchObject({ entryCountsAvailable: false });
    expect(result.current.assignments[0].totalEntries).not.toBe(1);
  });

  // MYK9-774: the classes read now throws on a failed device read. Here that
  // loses only the live overlay; each assignment carries its own class snapshot,
  // so the judge still sees their classes from the device instead of an error.
  it('keeps the snapshot classes when the live classes read fails', async () => {
    mockGetAll.mockResolvedValueOnce([makeReplicated({ id: 'a-mine' })]);
    mockClassesGetAll.mockRejectedValueOnce(
      new Error("This device couldn't read its saved show data.")
    );

    const { result } = renderHook(() => useJudgeAssignments(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.assignments.map(a => a.id)).toEqual(['a-mine']);
    expect(mockFrom).not.toHaveBeenCalled();
    expect(result.current.isError).toBe(false);
  });

  it('overlays live class status/progress from the classes store over the snapshot', async () => {
    // Snapshot says in_progress with 5 scored; the live class has finished.
    mockGetAll.mockResolvedValueOnce([
      makeReplicated({
        id: 'a-1',
        classId: 'class-1',
        classStatus: 'in_progress',
        classScoredCount: 5,
      }),
    ]);
    mockClassesGetAll.mockResolvedValueOnce([
      {
        id: 'class-1',
        classStatus: 'completed',
        checkedInCount: 18,
        scoredCount: 20,
        totalEntriesCount: 20,
      },
    ]);

    const { result } = renderHook(() => useJudgeAssignments(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.assignments[0]).toMatchObject({
      status: 'completed',
      checkedInEntries: 14,
      completedEntries: 5,
      totalEntries: 20,
      entryCountsAvailable: true,
    });
  });

  it('overlays a ring posted or cleared after the snapshot, and keeps it when unknown (MYK9-3294)', async () => {
    mockGetAll.mockResolvedValueOnce([
      makeReplicated({ id: 'a-1', classId: 'class-1', classRing: 'Ring 1' }),
      makeReplicated({ id: 'a-2', classId: 'class-2', classRing: 'Ring 1' }),
      makeReplicated({ id: 'a-3', classId: 'class-3', classRing: 'Ring 1' }),
    ]);
    mockClassesGetAll.mockResolvedValueOnce([
      { id: 'class-1', classStatus: 'setup', ring: 'Gym' },
      { id: 'class-2', classStatus: 'setup', ring: null },
      { id: 'class-3', classStatus: 'setup' },
    ]);

    const { result } = renderHook(() => useJudgeAssignments(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    const ringOf = (classId: string) =>
      result.current.assignments.find(a => a.classId === classId)?.ringNumber;
    expect(ringOf('class-1')).toBe('Gym');
    expect(ringOf('class-2')).toBeNull();
    expect(ringOf('class-3')).toBe('Ring 1');
  });

  it('shows a start time or expected start changed after the snapshot (MYK9-3601)', async () => {
    const snapshot = { classStartTime: '09:00:00' };
    mockGetAll.mockResolvedValueOnce([
      makeReplicated({ id: 'a-1', classId: 'posted', classStartTime: null }),
      makeReplicated({ id: 'a-2', classId: 'moved', ...snapshot }),
      makeReplicated({ id: 'a-3', classId: 'expected', ...snapshot }),
      makeReplicated({
        id: 'a-4',
        classId: 'expected-cleared',
        ...snapshot,
        classRevisedExpectedStart: '2026-06-10T20:00:00+00:00',
      }),
      makeReplicated({ id: 'a-5', classId: 'time-cleared', ...snapshot }),
    ]);
    mockClassesGetAll.mockResolvedValueOnce([
      { id: 'posted', startTime: '10:00:00', revisedExpectedStart: null },
      { id: 'moved', startTime: '11:00:00', revisedExpectedStart: null },
      { id: 'expected', startTime: '09:00:00', revisedExpectedStart: '2026-06-10T18:30:00+00:00' },
      { id: 'expected-cleared', startTime: '09:00:00', revisedExpectedStart: null },
      { id: 'time-cleared', startTime: undefined, revisedExpectedStart: null },
    ]);

    const { result } = renderHook(() => useJudgeAssignments(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    const timeOf = (classId: string) => {
      const c = result.current.assignments.find(a => a.classId === classId)!;
      return [c.hasStartTime ? c.scheduledTime.toISOString() : null, c.isExpectedStart];
    };
    // Chicago is UTC-5 in June.
    expect(timeOf('posted')).toEqual(['2026-06-10T15:00:00.000Z', false]);
    expect(timeOf('moved')).toEqual(['2026-06-10T16:00:00.000Z', false]);
    expect(timeOf('expected')).toEqual(['2026-06-10T18:30:00.000Z', true]);
    expect(timeOf('expected-cleared')).toEqual(['2026-06-10T14:00:00.000Z', false]);
    expect(timeOf('time-cleared')).toEqual([null, false]);
  });

  it('drops a class the live classes store reports as cancelled', async () => {
    mockGetAll.mockResolvedValueOnce([makeReplicated({ id: 'a-1', classId: 'class-1' })]);
    mockClassesGetAll.mockResolvedValueOnce([{ id: 'class-1', classStatus: 'cancelled' }]);

    const { result } = renderHook(() => useJudgeAssignments(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.assignments).toEqual([]);
  });

  it('keeps the snapshot when the class is not replicated (show not entered)', async () => {
    mockGetAll.mockResolvedValueOnce([
      makeReplicated({ id: 'a-1', classId: 'class-elsewhere', classStatus: 'in_progress' }),
    ]);
    mockClassesGetAll.mockResolvedValueOnce([{ id: 'some-other-class', classStatus: 'completed' }]);

    const { result } = renderHook(() => useJudgeAssignments(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.assignments[0]).toMatchObject({ status: 'in-progress' });
  });

  it('falls back to a PostgREST query when the replication store is cold', async () => {
    mockGetAll.mockResolvedValueOnce([]);
    mockIn.mockResolvedValueOnce({ data: [makeRow()], error: null });

    const { result } = renderHook(() => useJudgeAssignments(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(mockFrom).toHaveBeenCalledWith('judge_assignments');
    expect(mockSelect).toHaveBeenCalledWith(JUDGE_ASSIGNMENTS_SELECT);
    expect(mockEq).toHaveBeenCalledWith('person_id', 'person-123');
    expect(mockIn).toHaveBeenCalledWith('status', ['confirmed', 'invited']);
    expect(result.current.assignments.map(a => a.id)).toEqual(['assignment-1']);
  });

  it('hides a known draft show on the cold-store PostgREST path', async () => {
    mockGetAll.mockResolvedValueOnce([]);
    mockIn.mockResolvedValueOnce({ data: [makeRow()], error: null });
    mockShowsIn.mockResolvedValueOnce({ data: [{ id: 'show-1', status: 'draft' }], error: null });

    const { result } = renderHook(() => useJudgeAssignments(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.assignments).toEqual([]);
  });

  it('falls back to PostgREST when the replication store throws', async () => {
    mockGetAll.mockRejectedValueOnce(new Error('store unavailable'));
    mockIn.mockResolvedValueOnce({ data: [makeRow()], error: null });

    const { result } = renderHook(() => useJudgeAssignments(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(mockFrom).toHaveBeenCalledWith('judge_assignments');
    expect(result.current.assignments.map(a => a.id)).toEqual(['assignment-1']);
  });

  it('returns mapped assignments sorted by scheduled time', async () => {
    mockGetAll.mockResolvedValueOnce([
      makeReplicated({ id: 'a-later', classStartTime: '13:00:00' }),
      makeReplicated({ id: 'a-earlier', classStartTime: '08:00:00' }),
    ]);

    const { result } = renderHook(() => useJudgeAssignments(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.assignments.map(a => a.id)).toEqual(['a-earlier', 'a-later']);
  });

  it('surfaces an error when both replication and PostgREST fail', async () => {
    mockGetAll.mockResolvedValueOnce([]);
    mockIn.mockResolvedValueOnce({ data: null, error: { message: 'DB error' } });

    const { result } = renderHook(() => useJudgeAssignments(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isError).toBe(true));

    expect(result.current.assignments).toEqual([]);
  });

  it('marks totals unavailable when the scoped entry replica is cold', async () => {
    mockGetAll.mockResolvedValueOnce([makeReplicated({ classTotalEntries: 20 })]);
    mockEntriesGetByShow.mockResolvedValueOnce([]);
    mockEntriesGetSyncMetadata.mockResolvedValueOnce(null);

    const { result } = renderHook(() => useJudgeAssignments(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.assignments[0]).toMatchObject({
      totalEntries: 20,
      entryCountsAvailable: false,
    });
  });

  it('reports loading (not empty) while the judge identity is still resolving', () => {
    mockPersonId.current = undefined;

    const { result } = renderHook(() => useJudgeAssignments(), { wrapper: createWrapper() });

    expect(result.current.isLoading).toBe(true);
    expect(result.current.assignments).toEqual([]);
    expect(mockGetAll).not.toHaveBeenCalled();
    expect(mockFrom).not.toHaveBeenCalled();
  });
});
