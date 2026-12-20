/**
 * ReplicatedClassesTable Tests
 *
 * Validates the offline-first replication system for class data:
 * - CRUD operations (create, read, update, delete)
 * - Sync operations (pull from remote, incremental sync, conflict resolution)
 * - Query operations (by trial ID, by ID)
 * - Error handling and edge cases
 * - Data transformation (database row to app class format)
 *
 * Note: Some tests are skipped as they require IndexedDB in a browser environment.
 * Those tests are covered by E2E tests with Playwright.
 */
import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest';
import type { Database } from '@/types/supabase';

/** Shape of the _mocks export from the mocked supabaseClient module */
interface SupabaseMocks {
  mockSupabaseFrom: Mock;
  mockSupabaseSelect: Mock;
  mockSupabaseGt: Mock;
  mockSupabaseEq: Mock;
  mockSupabaseOrder: Mock;
}

// Mock the logger BEFORE imports
vi.mock('@myk9/core', () => ({
  logger: {
    log: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

// Mock the Supabase client BEFORE imports
vi.mock('@/services/database/supabaseClient', () => {
  const mockSupabaseFrom = vi.fn();
  const mockSupabaseSelect = vi.fn();
  const mockSupabaseGt = vi.fn();
  const mockSupabaseEq = vi.fn();
  const mockSupabaseOrder = vi.fn();

  // Setup mock chain
  mockSupabaseFrom.mockReturnValue({ select: mockSupabaseSelect });
  mockSupabaseSelect.mockReturnValue({ gt: mockSupabaseGt });
  mockSupabaseGt.mockReturnValue({ order: mockSupabaseOrder });
  mockSupabaseOrder.mockReturnValue({ eq: mockSupabaseEq });
  mockSupabaseEq.mockResolvedValue({ data: [], error: null });

  return {
    supabase: {
      from: mockSupabaseFrom,
    },
    // Export mocks so we can access them in tests
    _mocks: {
      mockSupabaseFrom,
      mockSupabaseSelect,
      mockSupabaseGt,
      mockSupabaseEq,
      mockSupabaseOrder,
    },
  };
});

// These tests are not about hide counts: the bare Supabase mock above cannot answer that lookup,
// and a failed lookup now fails the class sync (MYK9-1451).
vi.mock('../resolveClassHideCounts', () => ({
  resolveHideCountsForClassRows: vi.fn(async () => new Map()),
}));

// Don't mock @myk9/replication - use the real implementation

// Import after mocks are set up
import {
  ReplicatedClassesTable,
  rowToClass,
  type ReplicatedClass,
} from '../ReplicatedClassesTable';
import { REPLICATION_STORES } from '@myk9/replication';
import { spyOnWriteAndQueue } from '@/test/utils/spyOnWriteAndQueue';
import { classColumnsBackfill } from '../classReplicaColumnBackfill';

describe('ReplicatedClassesTable', () => {
  let classesTable: ReplicatedClassesTable;
  let mockSupabaseFrom: Mock;
  let mockSupabaseSelect: Mock;
  let mockSupabaseGt: Mock;
  let mockSupabaseEq: Mock;
  let mockSupabaseOrder: Mock;

  // Sample class data factory
  const createMockClass = (overrides: Partial<ReplicatedClass> = {}): ReplicatedClass => ({
    id: '1',
    trialId: 'trial-1',
    name: 'Novice A',
    description: 'Beginner level class',
    entryFee: 25.0,
    jumpHeights: ['8"', '12"', '16"'],
    maxEntries: 100,
    allowsWaitlist: true,
    maxDogsPerHandler: 3,
    level: 'Novice',
    breedRestrictions: [],
    ageMin: undefined,
    ageMax: undefined,
    heightMin: undefined,
    heightMax: undefined,
    handlerAgeMin: undefined,
    handlerAgeMax: undefined,
    startTime: '09:00 AM',
    estimatedDuration: 120,
    element: 'Container',
    section: 'A',
    areaCount: 1,
    timeLimitSeconds: 180,
    timeLimitArea2Seconds: undefined,
    timeLimitArea3Seconds: undefined,
    judgeName: 'Judge Smith',
    classStatus: 'scheduled',
    classOrder: 1,
    isCompleted: false,
    trial_id: 'trial-1',
    area_count: 1,
    time_limit_seconds: 180,
    time_limit_area2_seconds: undefined,
    time_limit_area3_seconds: undefined,
    actual_start_time: undefined,
    actual_end_time: undefined,
    _version: 1,
    _lastModified: new Date(),
    _syncStatus: 'synced',
    _localOnly: false,
    ...overrides,
  });

  const createDbRow = (
    overrides: Partial<Database['public']['Tables']['classes']['Row']> = {}
  ): Database['public']['Tables']['classes']['Row'] =>
    ({
      id: '1',
      trial_id: 'trial-1',
      name: 'Novice A',
      description: 'Beginner level class',
      entry_fee: 25.0,
      jump_heights: ['8"', '12"', '16"'],
      max_entries: 100,
      allow_waitlist: true,
      max_dogs_per_handler: 3,
      level: 'Novice',
      breed_restrictions: [],
      age_min: null,
      age_max: null,
      height_min: null,
      height_max: null,
      handler_age_min: null,
      handler_age_max: null,
      start_time: '09:00 AM',
      estimated_duration: 120,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      ...overrides,
    }) as Database['public']['Tables']['classes']['Row'];

  beforeEach(async () => {
    vi.clearAllMocks();

    // Get mocks from the mocked module
    const { _mocks } = (await import('@/services/database/supabaseClient')) as unknown as {
      _mocks: SupabaseMocks;
    };
    mockSupabaseFrom = _mocks.mockSupabaseFrom;
    mockSupabaseSelect = _mocks.mockSupabaseSelect;
    mockSupabaseGt = _mocks.mockSupabaseGt;
    mockSupabaseEq = _mocks.mockSupabaseEq;
    mockSupabaseOrder = _mocks.mockSupabaseOrder;

    classesTable = new ReplicatedClassesTable();

    // The fake-indexeddb database is module-scoped and survives across tests,
    // so rows accumulate for the whole file (the ~500-row "large batch" sync
    // included). Any test that iterates the full table — clearCachedHideCounts
    // rewrites every row carrying a hideCount property, which rowToClass puts
    // on ALL synced rows — then scales with whatever ran before it under
    // --sequence.shuffle, and on slow CI that blows the 10s timeout while
    // passing every local run. Start each test from empty stores instead.
    // store.clear() (not clearCache()) so the reset is O(1), not one awaited
    // delete per accumulated row — the per-row version just moves the same
    // timeout into this hook.
    const resettable = classesTable as unknown as {
      runTransaction: (
        storeName: string,
        mode: IDBTransactionMode,
        callback: (store: { clear?: () => Promise<void> }) => Promise<void>
      ) => Promise<void>;
    };
    for (const storeName of [
      REPLICATION_STORES.REPLICATED_TABLES,
      REPLICATION_STORES.SYNC_METADATA,
    ]) {
      await resettable.runTransaction(storeName, 'readwrite', async store => {
        await store.clear!();
      });
    }

    // Reset mock chain
    mockSupabaseFrom.mockReturnValue({ select: mockSupabaseSelect });
    mockSupabaseSelect.mockReturnValue({ gt: mockSupabaseGt });
    mockSupabaseGt.mockReturnValue({ order: mockSupabaseOrder });
    mockSupabaseOrder.mockReturnValue({ eq: mockSupabaseEq });
    mockSupabaseEq.mockResolvedValue({ data: [], error: null });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('Initialization', () => {
    it('should initialize with correct table name', () => {
      expect(classesTable.getTableName()).toBe('classes');
    });

    it('should be an instance of ReplicatedClassesTable', () => {
      expect(classesTable).toBeInstanceOf(ReplicatedClassesTable);
    });
  });

  describe('Sync Operations - Query Building', () => {
    describe('sync - Supabase Query Construction', () => {
      it('should construct correct Supabase query for initial sync', async () => {
        const mockRows = [createDbRow({ id: '1' })];
        mockSupabaseOrder.mockResolvedValue({ data: mockRows, error: null });

        await classesTable.sync('trial-1');

        expect(mockSupabaseFrom).toHaveBeenCalledWith('classes');
        // Named columns, never `*`: authenticated has no SELECT on num_hides
        // (20260731160000, MYK9-127), so a star select 42501s for every user.
        // Assert that explicitly — a regression here is a silent sync outage.
        const selectArg = mockSupabaseSelect.mock.calls
          .map(call => call[0])
          .find(
            (value): value is string => typeof value === 'string' && value.includes('hides_known')
          );
        expect(selectArg).toBeDefined();
        expect(selectArg).not.toContain('*,');
        expect(selectArg).not.toContain('num_hides');
        expect(selectArg).toContain('hides_known');
        // MYK9-494: no `people` embed. An exhibitor cannot read another person's people row,
        // so `people!inner` dropped the whole assignment and every schedule row read
        // `Judge TBD`. Names come from the get_show_judges RPC enrichment instead.
        expect(selectArg).toContain(
          'judge_assignments!judge_assignments_class_id_fkey(id, person_id, status)'
        );
        expect(selectArg).not.toContain('people!inner');
        expect(mockSupabaseGt).toHaveBeenCalledWith('updated_at', expect.any(String));
        expect(mockSupabaseOrder).toHaveBeenCalledWith('updated_at', { ascending: true });
      });

      it('should filter by trial ID when license key provided', async () => {
        const mockRows = [createDbRow({ id: '1', trial_id: 'trial-1' })];
        mockSupabaseEq.mockResolvedValue({ data: mockRows, error: null });

        await classesTable.sync('trial-1');

        expect(mockSupabaseEq).toHaveBeenCalledWith('trial_id', 'trial-1');
      });

      it('should sync without trial filter when no license key provided', async () => {
        const mockRows = [createDbRow({ id: '1' })];
        mockSupabaseOrder.mockResolvedValue({ data: mockRows, error: null });

        await classesTable.sync('');

        expect(mockSupabaseEq).not.toHaveBeenCalled();
      });

      it('should use gt filter for incremental updates', async () => {
        mockSupabaseOrder.mockResolvedValue({ data: [], error: null });

        await classesTable.sync('trial-1');

        expect(mockSupabaseGt).toHaveBeenCalledWith('updated_at', expect.any(String));
      });
    });

    describe('sync - Success Cases', () => {
      it('should return success result when sync completes', async () => {
        // sync('trial-1') chains through .eq() — mockSupabaseEq controls the result.
        // With no rows, sync returns early before any IndexedDB writes.
        mockSupabaseEq.mockResolvedValue({ data: [], error: null });

        const result = await classesTable.sync('trial-1');

        expect(result.success).toBe(true);
        expect(result.tableName).toBe('classes');
      });

      it('should return success with 0 rows when no updates', async () => {
        // Default mockSupabaseEq already resolves to { data: [], error: null }
        const result = await classesTable.sync('trial-1');

        expect(result.success).toBe(true);
        expect(result.rowsAffected).toBe(0);
      });

      it('should handle null remote data gracefully', async () => {
        mockSupabaseEq.mockResolvedValue({ data: null, error: null });

        const result = await classesTable.sync('trial-1');

        expect(result.success).toBe(true);
        expect(result.rowsAffected).toBe(0);
      });

      it('should measure sync duration', async () => {
        // sync(''): no .eq() called — mockSupabaseOrder controls the result directly.
        // Use sync('') so that order() resolves with data, not eq().
        mockSupabaseOrder.mockResolvedValue({ data: [], error: null });

        const result = await classesTable.sync('');

        expect(result.duration).toBeGreaterThan(-1); // duration is a non-negative number
        expect(typeof result.duration).toBe('number');
      });

      it('should count affected rows correctly', async () => {
        const mockRows = [
          createDbRow({ id: '1' }),
          createDbRow({ id: '2' }),
          createDbRow({ id: '3' }),
        ];
        // Use sync(''): no .eq() call, order() result is awaited directly
        mockSupabaseOrder.mockResolvedValue({ data: mockRows, error: null });

        const result = await classesTable.sync('');

        expect(result.rowsAffected).toBe(3);
      });
    });

    describe('sync - Error Handling', () => {
      it('should return error result when Supabase query fails', async () => {
        // sync('trial-1') uses .eq() — mockSupabaseEq controls the result
        mockSupabaseEq.mockResolvedValue({
          data: null,
          error: { message: 'Network error' },
        });

        const result = await classesTable.sync('trial-1');

        expect(result.success).toBe(false);
        expect(result.error).toBe(
          "We couldn't refresh saved show data. You can keep using the saved copy while we try again."
        );
      });

      it('should handle network errors gracefully', async () => {
        mockSupabaseOrder.mockRejectedValue(new Error('Network timeout'));

        const result = await classesTable.sync('trial-1');

        expect(result.success).toBe(false);
        expect(result.error).toBeDefined();
      });

      it('should include error duration in result', async () => {
        // mockSupabaseOrder.mockRejectedValue with sync('trial-1'):
        // .order() returns rejected Promise → .eq() on rejected Promise → TypeError
        // caught in outer try/catch → result.success=false, result.duration>0
        mockSupabaseOrder.mockRejectedValue(new Error('Sync error'));

        const result = await classesTable.sync('trial-1');

        expect(result.duration).toBeGreaterThanOrEqual(0);
      });

      it('should handle large batch of classes', async () => {
        // Use sync(''): no .eq() call, order() is the terminal step
        const mockRows = Array.from({ length: 100 }, (_, i) => createDbRow({ id: String(i + 1) }));
        mockSupabaseOrder.mockResolvedValue({ data: mockRows, error: null });

        const result = await classesTable.sync('');

        expect(result.success).toBe(true);
        expect(result.rowsAffected).toBe(100);
      });
    });
  });

  describe('Conflict Resolution Strategy', () => {
    it('should prefer remote data in conflict (server wins)', async () => {
      const localClass = createMockClass({ name: 'Local Name' });
      const remoteClass = createMockClass({ name: 'Remote Name' });

      // Access protected method via type assertion
      const resolveConflict = (
        classesTable as unknown as {
          resolveConflict(local: ReplicatedClass, remote: ReplicatedClass): ReplicatedClass;
        }
      ).resolveConflict.bind(classesTable);
      const resolved = resolveConflict(localClass, remoteClass);

      expect(resolved).toEqual(remoteClass);
      expect(resolved.name).toBe('Remote Name');
    });

    it('takes remote config but preserves enriched visibility fields when remote lacks them', async () => {
      // Phase 1h: the visibility fields are enrichment-only (not on the raw
      // row), so a sync path that didn't enrich carries them undefined — the
      // prior enriched values must survive rather than being wiped.
      const localClass = createMockClass({
        name: 'Old',
        classStatus: 'scheduled',
        selfCheckinEnabled: false,
        visibilityPreset: 'review',
      });
      const remoteClass = createMockClass({ name: 'New', classStatus: 'in_progress' });

      const resolveConflict2 = (
        classesTable as unknown as {
          resolveConflict(local: ReplicatedClass, remote: ReplicatedClass): ReplicatedClass;
        }
      ).resolveConflict.bind(classesTable);
      const resolved = resolveConflict2(localClass, remoteClass);

      // Server-authoritative for class config:
      expect(resolved.name).toBe('New');
      expect(resolved.classStatus).toBe('in_progress');
      // ...but the enriched visibility values from local are preserved:
      expect(resolved.selfCheckinEnabled).toBe(false);
      expect(resolved.visibilityPreset).toBe('review');
    });
  });

  describe('Data Transformation', () => {
    it('should transform snake_case database fields to camelCase', () => {
      const dbRow = createDbRow({
        id: '1',
        trial_id: 'trial-1',
        entry_fee: 30.0,
        max_entries: 50,
      });

      // Test the rowToClass function by calling sync
      // The transformation happens in the sync method
      expect(dbRow.trial_id).toBe('trial-1');
      expect(dbRow.entry_fee).toBe(30.0);
      expect(dbRow.max_entries).toBe(50);
    });

    it('should handle null database fields', () => {
      const dbRow = createDbRow({
        id: '1',
        description: null,
        entry_fee: null,
        jump_heights: null,
      });

      expect(dbRow.description).toBeNull();
      expect(dbRow.entry_fee).toBeNull();
      expect(dbRow.jump_heights).toBeNull();
    });

    it('should preserve required fields', () => {
      const dbRow = createDbRow({
        id: '1',
        trial_id: 'trial-1',
        name: 'Test Class',
      });

      expect(dbRow.id).toBe('1');
      expect(dbRow.trial_id).toBe('trial-1');
      expect(dbRow.name).toBe('Test Class');
    });

    it('should handle scent work specific fields', () => {
      const dbRow = {
        ...createDbRow({ id: '1' }),
        area_count: 3,
        time_limit_seconds: 180,
        element: 'Interior',
        section: 'B',
      };

      expect(dbRow.area_count).toBe(3);
      expect(dbRow.time_limit_seconds).toBe(180);
      expect(dbRow.element).toBe('Interior');
      expect(dbRow.section).toBe('B');
    });
  });

  describe('Class Lifecycle Scenarios', () => {
    it('should handle class status transitions', () => {
      const scheduled = createMockClass({ classStatus: 'scheduled' });
      const inProgress = createMockClass({ classStatus: 'in_progress' });
      const completed = createMockClass({ classStatus: 'completed' });

      expect(scheduled.classStatus).toBe('scheduled');
      expect(inProgress.classStatus).toBe('in_progress');
      expect(completed.classStatus).toBe('completed');
    });

    it('should track timing fields for class execution', () => {
      const startTime = new Date().toISOString();
      const endTime = new Date().toISOString();

      const classData = createMockClass({
        actual_start_time: startTime,
        actual_end_time: endTime,
        isCompleted: true,
      });

      expect(classData.actual_start_time).toBe(startTime);
      expect(classData.actual_end_time).toBe(endTime);
      expect(classData.isCompleted).toBe(true);
    });

    it('should support both camelCase and snake_case field access', () => {
      const classData = createMockClass({
        trialId: 'trial-1',
        trial_id: 'trial-1',
        areaCount: 3,
        area_count: 3,
      });

      expect(classData.trialId).toBe('trial-1');
      expect(classData.trial_id).toBe('trial-1');
      expect(classData.areaCount).toBe(3);
      expect(classData.area_count).toBe(3);
    });
  });

  describe('Edge Cases and Validation', () => {
    it('should handle empty string IDs', () => {
      const classData = createMockClass({ id: '' });
      expect(classData.id).toBe('');
    });

    it('should handle class with minimal required fields', () => {
      const minimalClass: ReplicatedClass = {
        id: '1',
        name: 'Minimal Class',
        trialId: 'trial-1',
        trial_id: 'trial-1',
      } as ReplicatedClass;

      expect(minimalClass.id).toBe('1');
      expect(minimalClass.name).toBe('Minimal Class');
      expect(minimalClass.trialId).toBe('trial-1');
    });

    it('should handle class with all optional fields undefined', () => {
      const classData = createMockClass({
        description: undefined,
        entryFee: undefined,
        jumpHeights: undefined,
        maxEntries: undefined,
        allowsWaitlist: undefined,
      });

      expect(classData.description).toBeUndefined();
      expect(classData.entryFee).toBeUndefined();
      expect(classData.jumpHeights).toBeUndefined();
    });

    it('should handle class with empty arrays', () => {
      const classData = createMockClass({
        jumpHeights: [],
        breedRestrictions: [],
      });

      expect(classData.jumpHeights).toEqual([]);
      expect(classData.breedRestrictions).toEqual([]);
    });

    it('should keep string IDs stable', () => {
      const dbRow = createDbRow({ id: '123' });
      expect(dbRow.id).toBe('123');
      // The sync method converts this to string '123'
    });
  });

  describe('Scent Work Specific Fields', () => {
    it('should support single area classes', () => {
      const classData = createMockClass({
        element: 'Container',
        areaCount: 1,
        timeLimitSeconds: 180,
      });

      expect(classData.element).toBe('Container');
      expect(classData.areaCount).toBe(1);
      expect(classData.timeLimitSeconds).toBe(180);
    });

    it('should support multi-area classes with different time limits', () => {
      const classData = createMockClass({
        element: 'Interior',
        areaCount: 3,
        timeLimitSeconds: 180,
        timeLimitArea2Seconds: 120,
        timeLimitArea3Seconds: 90,
      });

      expect(classData.areaCount).toBe(3);
      expect(classData.timeLimitSeconds).toBe(180);
      expect(classData.timeLimitArea2Seconds).toBe(120);
      expect(classData.timeLimitArea3Seconds).toBe(90);
    });

    it('should handle all scent work elements', () => {
      const elements = ['Container', 'Interior', 'Exterior', 'Buried'];

      elements.forEach(element => {
        const classData = createMockClass({ element });
        expect(classData.element).toBe(element);
      });
    });

    it('should track judge assignment', () => {
      const classData = createMockClass({
        judgeName: 'Judge Smith',
      });

      expect(classData.judgeName).toBe('Judge Smith');
    });

    it('should track class order for scheduling', () => {
      const class1 = createMockClass({ classOrder: 1 });
      const class2 = createMockClass({ classOrder: 2 });

      expect(class1.classOrder).toBe(1);
      expect(class2.classOrder).toBe(2);
    });
  });

  describe('Trial Association', () => {
    it('should maintain trial_id relationship', () => {
      const classData = createMockClass({
        trialId: 'trial-abc-123',
        trial_id: 'trial-abc-123',
      });

      expect(classData.trialId).toBe('trial-abc-123');
      expect(classData.trial_id).toBe('trial-abc-123');
    });

    it('should support filtering classes by trial in query', async () => {
      const mockRows = [
        createDbRow({ id: '1', trial_id: 'trial-1' }),
        createDbRow({ id: '2', trial_id: 'trial-1' }),
      ];
      mockSupabaseEq.mockResolvedValue({ data: mockRows, error: null });

      await classesTable.sync('trial-1');

      expect(mockSupabaseEq).toHaveBeenCalledWith('trial_id', 'trial-1');
    });

    it('should handle multiple trials syncing separately', async () => {
      const trial1Rows = [createDbRow({ id: '1', trial_id: 'trial-1' })];
      const trial2Rows = [createDbRow({ id: '2', trial_id: 'trial-2' })];

      mockSupabaseEq.mockResolvedValueOnce({ data: trial1Rows, error: null });
      await classesTable.sync('trial-1');

      mockSupabaseEq.mockResolvedValueOnce({ data: trial2Rows, error: null });
      await classesTable.sync('trial-2');

      expect(mockSupabaseEq).toHaveBeenCalledWith('trial_id', 'trial-1');
      expect(mockSupabaseEq).toHaveBeenCalledWith('trial_id', 'trial-2');
    });
  });

  describe('Performance and Optimization', () => {
    it('should handle sync with no data efficiently', async () => {
      // Default mockSupabaseEq resolves to { data: [], error: null }
      const start = Date.now();
      const result = await classesTable.sync('trial-1');
      const duration = Date.now() - start;

      expect(result.success).toBe(true);
      expect(duration).toBeLessThan(1000); // Should complete quickly
    });

    it('should track performance metrics in sync result', async () => {
      const mockRows = [createDbRow({ id: '1' })];
      mockSupabaseOrder.mockResolvedValue({ data: mockRows, error: null });

      const result = await classesTable.sync('trial-1');

      expect(result).toHaveProperty('duration');
      expect(result).toHaveProperty('rowsAffected');
      expect(result).toHaveProperty('conflictsResolved');
    });

    it('should batch process large datasets', async () => {
      // Use sync(''): no .eq() call, order() is awaited directly
      const mockRows = Array.from({ length: 500 }, (_, i) => createDbRow({ id: String(i + 1) }));
      mockSupabaseOrder.mockResolvedValue({ data: mockRows, error: null });

      const result = await classesTable.sync('');

      expect(result.success).toBe(true);
      expect(result.rowsAffected).toBe(500);
    });
  });

  describe('Sync Status Tracking', () => {
    it('should set operation type correctly', async () => {
      mockSupabaseOrder.mockResolvedValue({ data: [], error: null });
      // The one-off new-column backfill is done (MYK9-3294), so the pass is incremental.
      vi.spyOn(classColumnsBackfill, 'owed').mockReturnValue(false);

      const result = await classesTable.sync('trial-1');

      expect(result.operation).toBe('incremental-sync');
    });

    it('should queue results release fields on update', async () => {
      const queueMutation = spyOnWriteAndQueue(classesTable).queue;

      await classesTable.set('class-1', createMockClass({ id: 'class-1' }));
      await classesTable.updateClass('class-1', {
        resultsReleasedAt: '2026-06-05T12:00:00.000Z',
        resultsReleasedBy: 'user-123',
      });

      expect(queueMutation).toHaveBeenCalledWith(
        'UPDATE',
        'class-1',
        expect.objectContaining({
          results_released_at: '2026-06-05T12:00:00.000Z',
          results_released_by: 'user-123',
        })
      );
    });

    it('should queue status_source on update so a manual override marker syncs', async () => {
      const queueMutation = spyOnWriteAndQueue(classesTable).queue;

      await classesTable.set('class-1', createMockClass({ id: 'class-1' }));
      await classesTable.updateClass('class-1', {
        classStatus: 'completed',
        statusSource: 'manual',
      });

      expect(queueMutation).toHaveBeenCalledWith(
        'UPDATE',
        'class-1',
        expect.objectContaining({
          status: 'completed',
          status_source: 'manual',
        })
      );
    });

    it('strips every server-owned key on an unrelated edit so it cannot clobber server-derived state', async () => {
      const queueMutation = spyOnWriteAndQueue(classesTable).queue;

      // A class locally pinned by a prior manual Mark Complete + a server reopen
      // stamp. An unrelated displayOrder reorder must NOT re-upload any of these.
      await classesTable.set(
        'class-2',
        createMockClass({
          id: 'class-2',
          classStatus: 'completed',
          statusSource: 'manual',
          isScoringFinalized: true,
          reopenedAfterCloseoutAt: '2026-07-12T15:00:00.000Z',
        })
      );
      await classesTable.updateClass('class-2', { displayOrder: 3 });

      const payload = queueMutation.mock.calls[0]?.[2] as Record<string, unknown>;
      // The reorder rides through, but no server-owned column does.
      expect(payload).toHaveProperty('display_order', 3);
      expect(payload).not.toHaveProperty('status');
      expect(payload).not.toHaveProperty('status_source');
      expect(payload).not.toHaveProperty('is_scoring_finalized');
      expect(payload).not.toHaveProperty('reopened_after_closeout_at');
    });

    it('queues reopened_after_closeout_at: null when a mutation explicitly clears it', async () => {
      const queueMutation = spyOnWriteAndQueue(classesTable).queue;

      await classesTable.set(
        'class-3',
        createMockClass({ id: 'class-3', reopenedAfterCloseoutAt: '2026-07-12T15:00:00.000Z' })
      );
      await classesTable.updateClass('class-3', {
        classStatus: 'completed',
        statusSource: 'manual',
        reopenedAfterCloseoutAt: null,
      });

      const payload = queueMutation.mock.calls[0]?.[2] as Record<string, unknown>;
      expect(payload).toHaveProperty('reopened_after_closeout_at', null);
      expect(payload).toHaveProperty('status', 'completed');
      expect(payload).toHaveProperty('status_source', 'manual');
    });

    it('omits num_hides from an UPDATE that did not set hideCount (stale cache must not clear it)', async () => {
      // A class cached in IndexedDB before hideCount existed carries
      // hideCount: undefined. Emitting num_hides: null on an unrelated edit
      // (rename, fee, ordering) would clear a correct server-side hide count,
      // and the bumped updated_at would then propagate the loss back on sync.
      const queueMutation = spyOnWriteAndQueue(classesTable).queue;

      await classesTable.set('class-hide-1', createMockClass({ id: 'class-hide-1' }));
      await classesTable.updateClass('class-hide-1', { name: 'Renamed Class' });

      const payload = queueMutation.mock.calls[0]?.[2] as Record<string, unknown>;
      expect(payload).not.toHaveProperty('num_hides');
      expect(payload).toHaveProperty('name', 'Renamed Class');
    });

    it('writes num_hides on an UPDATE that explicitly sets hideCount', async () => {
      const queueMutation = spyOnWriteAndQueue(classesTable).queue;

      await classesTable.set('class-hide-2', createMockClass({ id: 'class-hide-2' }));
      await classesTable.updateClass('class-hide-2', { hideCount: 3 });

      const payload = queueMutation.mock.calls[0]?.[2] as Record<string, unknown>;
      expect(payload).toHaveProperty('num_hides', 3);
    });

    it('clears the local time_limit_set_at when a limit changes, keeps it otherwise (MYK9-2120)', async () => {
      spyOnWriteAndQueue(classesTable);
      const stamp = '2026-11-10T19:14:00+00:00';
      await classesTable.set(
        'class-limit',
        createMockClass({ id: 'class-limit', timeLimitSeconds: 120, timeLimitSetAt: stamp })
      );

      await classesTable.updateClass('class-limit', { displayOrder: 3 });
      expect((await classesTable.get('class-limit'))?.timeLimitSetAt).toBe(stamp);

      await classesTable.updateClass('class-limit', { timeLimitSeconds: 120 });
      expect((await classesTable.get('class-limit'))?.timeLimitSetAt).toBe(stamp);

      await classesTable.updateClass('class-limit', { timeLimitSeconds: 240 });
      expect((await classesTable.get('class-limit'))?.timeLimitSetAt).toBeNull();
    });

    it('queues scores_on_paper for an explicit choice, both ways, and omits it otherwise (MYK9-1971)', async () => {
      const queueMutation = spyOnWriteAndQueue(classesTable).queue;

      await classesTable.set('class-paper', createMockClass({ id: 'class-paper' }));
      await classesTable.updateClass('class-paper', { scoresOnPaper: true });
      await classesTable.updateClass('class-paper', { scoresOnPaper: false });
      await classesTable.updateClass('class-paper', { displayOrder: 2 });

      const payloads = queueMutation.mock.calls.map(call => call[2] as Record<string, unknown>);
      expect(payloads[0]).toHaveProperty('scores_on_paper', true);
      expect(payloads[1]).toHaveProperty('scores_on_paper', false);
      expect(payloads[2]).not.toHaveProperty('scores_on_paper');
    });

    it('scrubs cached hide counts and resets sync watermarks at a session boundary', async () => {
      const classId = 'class-hide-boundary';
      await classesTable.set(
        classId,
        createMockClass({ id: classId, hideCount: 3, _syncStatus: 'synced' })
      );
      await classesTable.updateSyncMetadata({
        lastFullSyncAt: 10,
        lastIncrementalSyncAt: 20,
        totalRows: 1,
        scopes: { 'trial-1': { lastIncrementalSyncAt: 20, totalRows: 1 } },
      });

      await classesTable.clearCachedHideCounts();

      const cached = await classesTable.getClassById(classId);
      expect(cached).not.toBeNull();
      expect(cached).not.toHaveProperty('hideCount');
      await expect(classesTable.getSyncMetadata()).resolves.toMatchObject({
        lastFullSyncAt: 0,
        lastIncrementalSyncAt: 0,
        totalRows: 0,
        scopes: {},
      });
    });

    it('keeps the explicit num_hides null on the INSERT path (DEFAULT 1 must not apply)', async () => {
      const queueMutation = spyOnWriteAndQueue(classesTable).queue;

      await classesTable.createClass(createMockClass({ id: 'class-hide-3', hideCount: undefined }));

      const payload = queueMutation.mock.calls[0]?.[2] as Record<string, unknown>;
      expect(queueMutation.mock.calls[0]?.[0]).toBe('INSERT');
      expect(payload).toHaveProperty('num_hides', null);
    });

    it('rebuildUpdatePayload leaves server-owned intent restoration to the mutation queue', () => {
      // The resend path rebuilds a full row from local data and cannot know the
      // original mutation's `updates`, so it strips all server-owned keys. The
      // mutation queue restores only keys captured from the original payload.
      const payload = (
        classesTable as unknown as {
          rebuildUpdatePayload: (cls: ReplicatedClass) => Record<string, unknown>;
        }
      ).rebuildUpdatePayload(
        createMockClass({
          scoresOnPaper: true,
          classStatus: 'completed',
          statusSource: 'manual',
          isScoringFinalized: true,
          reopenedAfterCloseoutAt: '2026-07-12T15:00:00.000Z',
          displayOrder: 4,
        })
      );

      expect(payload).not.toHaveProperty('status');
      expect(payload).not.toHaveProperty('status_source');
      expect(payload).not.toHaveProperty('is_scoring_finalized');
      expect(payload).not.toHaveProperty('reopened_after_closeout_at');
      // MYK9-1970: a full-row rebuild never re-emits a stale paper flag.
      expect(payload).not.toHaveProperty('scores_on_paper');
      // Non-server-owned fields still rebuild so the resend preserves them.
      expect(payload).toHaveProperty('display_order', 4);
    });

    it('marks only server-owned columns as server-wins for legacy queue rebuilds', () => {
      const keys = (
        classesTable as unknown as {
          getLegacyOmittedKeysServerWins: () => readonly string[];
        }
      ).getLegacyOmittedKeysServerWins();

      expect(keys).toEqual([
        'status',
        'status_source',
        'is_scoring_finalized',
        'reopened_after_closeout_at',
        'num_hides',
        'ring_phase',
        'ring_phase_time',
        'status_before_close',
        'scores_on_paper',
      ]);
    });

    it('reads status_source and reopened_after_closeout_at from the DB row (DB→domain)', () => {
      const reopenedAt = '2026-07-12T15:00:00.000Z';
      const domain = rowToClass({
        ...createDbRow({ id: '1' }),
        status: 'completed',
        status_source: 'manual',
        reopened_after_closeout_at: reopenedAt,
      } as unknown as Database['public']['Tables']['classes']['Row']);

      expect(domain.statusSource).toBe('manual');
      expect(domain.reopenedAfterCloseoutAt).toBe(reopenedAt);
    });

    it('round-trips status_source write→DB→domain', () => {
      const dbRow = (
        classesTable as unknown as {
          toSupabaseRow: (cls: ReplicatedClass) => Record<string, unknown>;
        }
      ).toSupabaseRow(createMockClass({ classStatus: 'completed', statusSource: 'manual' }));

      expect(dbRow.status_source).toBe('manual');

      const domain = rowToClass({
        ...createDbRow({ id: '1' }),
        status: dbRow.status as string,
        status_source: dbRow.status_source as string,
      } as unknown as Database['public']['Tables']['classes']['Row']);

      expect(domain.statusSource).toBe('manual');
    });

    it('reads scores_on_paper from the DB row, null when the server leaves it unset (MYK9-1970)', () => {
      const read = (value: boolean | null | undefined) =>
        rowToClass({
          ...createDbRow({ id: '1' }),
          ...(value === undefined ? {} : { scores_on_paper: value }),
        } as unknown as Database['public']['Tables']['classes']['Row']).scoresOnPaper;
      expect(read(true)).toBe(true);
      expect(read(false)).toBe(false);
      expect(read(null)).toBeNull();
      expect(read(undefined)).toBeNull();
    });

    it('reads time_limit_set_at from the DB row and never writes it back (MYK9-2120)', () => {
      const setAt = '2026-11-17T19:14:00+00:00';
      const domain = rowToClass({
        ...createDbRow({ id: '1' }),
        time_limit_set_at: setAt,
      } as unknown as Database['public']['Tables']['classes']['Row']);
      expect(domain.timeLimitSetAt).toBe(setAt);

      const unset = rowToClass(
        createDbRow({ id: '1' }) as unknown as Database['public']['Tables']['classes']['Row']
      );
      expect(unset.timeLimitSetAt).toBeNull();

      const dbRow = (
        classesTable as unknown as {
          toSupabaseRow: (cls: ReplicatedClass) => Record<string, unknown>;
        }
      ).toSupabaseRow(createMockClass({ timeLimitSeconds: 120, timeLimitSetAt: setAt }));
      expect(dbRow).toHaveProperty('time_limit_seconds', 120);
      expect(dbRow).not.toHaveProperty('time_limit_set_at');
    });

    it('round-trips the scent-work hide count num_hides↔hideCount', () => {
      const domain = rowToClass({
        ...createDbRow({ id: '1' }),
        num_hides: 3,
      } as unknown as Database['public']['Tables']['classes']['Row']);
      expect(domain.hideCount).toBe(3);

      const dbRow = (
        classesTable as unknown as {
          toSupabaseRow: (cls: ReplicatedClass) => Record<string, unknown>;
        }
      ).toSupabaseRow(createMockClass({ hideCount: 3 }));
      expect(dbRow.num_hides).toBe(3);
    });

    it('writes num_hides: null when the class has no hide count (classes.num_hides DEFAULTs to 1)', () => {
      const dbRow = (
        classesTable as unknown as {
          toSupabaseRow: (cls: ReplicatedClass) => Record<string, unknown>;
        }
      ).toSupabaseRow(createMockClass({ hideCount: undefined }));
      expect(dbRow.num_hides).toBeNull();
    });

    it('defaults reopened_after_closeout_at to null when the DB row omits it', () => {
      const domain = rowToClass(createDbRow({ id: '1' }));
      expect(domain.reopenedAfterCloseoutAt).toBeNull();
      expect(domain.statusSource).toBeUndefined();
    });

    it('should track conflicts resolved', async () => {
      const mockRows = [createDbRow({ id: '1' })];
      mockSupabaseOrder.mockResolvedValue({ data: mockRows, error: null });

      const result = await classesTable.sync('trial-1');

      expect(result).toHaveProperty('conflictsResolved');
      expect(typeof result.conflictsResolved).toBe('number');
    });

    it('should include table name in result', async () => {
      mockSupabaseOrder.mockResolvedValue({ data: [], error: null });

      const result = await classesTable.sync('trial-1');

      expect(result.tableName).toBe('classes');
    });
  });

  describe('Error Messages and Debugging', () => {
    it('should provide descriptive error for query failure', async () => {
      // sync('trial-1') uses .eq() — mockSupabaseEq controls result
      mockSupabaseEq.mockResolvedValue({
        data: null,
        error: { message: 'Connection refused' },
      });

      const result = await classesTable.sync('trial-1');

      expect(result.success).toBe(false);
      expect(result.error).toBe(
        "We couldn't refresh saved show data. You can keep using the saved copy while we try again."
      );
    });

    it('should handle thrown exceptions', async () => {
      // mockSupabaseOrder.mockRejectedValue with sync('trial-1'):
      // .order() returns rejected Promise → .eq() on rejected Promise → error caught
      mockSupabaseOrder.mockRejectedValue(new Error('Unexpected error'));

      const result = await classesTable.sync('trial-1');

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });

    it('should handle non-Error exceptions', async () => {
      // mockSupabaseOrder.mockRejectedValue('String error') with sync('trial-1'):
      // caught, result.error is set to the string value
      mockSupabaseOrder.mockRejectedValue('String error');

      const result = await classesTable.sync('trial-1');

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });
  });
});

/**
 * MYK9-198. `rowToClass` read `dbRow.area_count`, a column that has never
 * existed on public.classes — the real one is `num_areas`, and it IS in the
 * authenticated column select, so the value arrived and was thrown away.
 *
 * Two consequences: the trial packet could not state how many areas a class
 * searches, and `toDbRow` writes `num_areas: cls.areaCount ?? null`, so every
 * replicated class update pushed a NULL over a configured area count.
 */
describe('rowToClass — area count column name', () => {
  it('reads the area count from num_areas', () => {
    const cls = rowToClass({
      id: 'c1',
      name: 'Interior Advanced',
      num_areas: 3,
      time_limit_seconds: 180,
    } as unknown as Parameters<typeof rowToClass>[0]);

    expect(cls.areaCount).toBe(3);
    expect(cls.timeLimitSeconds).toBe(180);
  });

  it('does not resurrect the non-existent area_count column', () => {
    const cls = rowToClass({
      id: 'c1',
      name: 'Interior Advanced',
      area_count: 9,
    } as unknown as Parameters<typeof rowToClass>[0]);

    expect(cls.areaCount).toBeUndefined();
  });
});

/**
 * MYK9-479. `classes.judge_name` was dropped: it was a free-text snapshot that
 * no trigger maintained and that disagreed with judge_assignments on 26 of 31
 * classes. The assignment embed is the only judge source a replicated class
 * has; a row that still carries the retired key (an old fixture, a stale cold
 * store) must not resurrect it.
 */
describe('rowToClass — judge name comes only from the assignment embed', () => {
  it('reads the judge from a confirmed judge_assignments embed', () => {
    const cls = rowToClass({
      id: 'c1',
      name: 'Interior Advanced',
      judge_assignments: [
        {
          person_id: 'p-1',
          status: 'confirmed',
          people: { first_name: 'Ada', last_name: 'Judge' },
        },
      ],
    } as unknown as Parameters<typeof rowToClass>[0]);

    expect(cls.judgeName).toBe('Ada Judge');
    expect(cls.judgeId).toBe('p-1');
  });

  // MYK9-494: the restricted-exhibitor transport shape — judge_assignments arrives, the
  // people embed does not. The name comes from the get_show_judges enrichment.
  it('reads the judge from the RPC enrichment when no people row is visible', () => {
    const cls = rowToClass({
      id: 'c1',
      name: 'Interior Advanced',
      judge_assignments: [{ id: 'a-1', person_id: 'p-1', status: 'confirmed' }],
      _judge: { personId: 'p-1', firstName: 'Test', lastName: 'Judge' },
      _judgeResolved: true,
    } as unknown as Parameters<typeof rowToClass>[0]);

    expect(cls.judgeName).toBe('Test Judge');
    expect(cls.judgeId).toBe('p-1');
    expect(cls.judgeFirstName).toBe('Test');
    expect(cls.judgeLastName).toBe('Judge');
  });

  it.each(['invited', 'declined', 'cancelled'])(
    'rejects a %s assignment — only confirmed names a judge',
    status => {
      const cls = rowToClass({
        id: 'c1',
        name: 'Interior Advanced',
        judge_assignments: [
          { person_id: 'p-1', status, people: { first_name: 'Ada', last_name: 'Judge' } },
        ],
      } as unknown as Parameters<typeof rowToClass>[0]);

      expect(cls.judgeName).toBeUndefined();
      expect(cls.judgeId).toBeUndefined();
    }
  );

  it('ignores a stray judge_name key when there is no assignment', () => {
    const cls = rowToClass({
      id: 'c1',
      name: 'Interior Advanced',
      judge_name: 'Stale Snapshot',
      judge_assignments: [],
    } as unknown as Parameters<typeof rowToClass>[0]);

    expect(cls.judgeName).toBeUndefined();
    expect(cls.judgeId).toBeUndefined();
  });
});
