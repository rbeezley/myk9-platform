/**
 * ReplicatedClubsTable Tests
 *
 * Validates offline-first club data replication for myK9Show:
 * - Club CRUD operations (create, read, update, delete)
 * - Club profile management (name, contact info, affiliations)
 * - Club search and filtering (by name, region, email, city)
 * - Cache management and invalidation
 * - Sync operations with conflict resolution (server-authoritative)
 * - Offline-first behavior (local mutations queued for sync)
 * - Data transformation (rowToClub conversion)
 * - Error handling and edge cases
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ReplicatedClubsTable, type ReplicatedClub } from '../ReplicatedClubsTable';
import { fromAny } from '@total-typescript/shoehorn';

// Mock dependencies
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        is: vi.fn(() => ({
          gt: vi.fn(() => ({
            order: vi.fn(() => ({
              // Chainable mock
            })),
          })),
        })),
      })),
    })),
    // MYK9-572 round 2 (P1-1): sync() now reads the session up front to
    // decide whether to prune. Default every test to an authenticated
    // session so the pre-existing sync/reconcile tests below (written before
    // this check existed) keep exercising the same "authenticated" path;
    // the dedicated anon/sign-in-transition tests further down override this
    // per-test.
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: { user: { id: 'test-user' } } },
      }),
    },
  },
}));

vi.mock('@myk9/core', () => ({
  logger: {
    log: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
  },
}));

/**
 * A chain for one paged PostgREST read: every builder step returns the chain, and the
 * terminal `range`/`limit` answers `firstPage` once, then the empty page that ends a
 * pager (MYK9-2252).
 */
function pagedChain(firstPage: unknown, firstError: unknown = null) {
  const answer = vi
    .fn()
    .mockResolvedValueOnce({ data: firstPage, error: firstError })
    .mockResolvedValue({ data: [], error: null });
  const chain: Record<string, unknown> = {};
  for (const step of ['is', 'order', 'or', 'abortSignal', 'eq']) chain[step] = () => chain;
  const mockGt = vi.fn().mockImplementation(() => chain);
  chain.gt = mockGt;
  chain.range = answer;
  chain.limit = answer;
  return { chain, mockGt, answer };
}

describe('ReplicatedClubsTable', () => {
  let table: ReplicatedClubsTable;

  beforeEach(async () => {
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
    localStorage.clear();
    // The account that filled the replica: tests seed rows as this account unless they say otherwise.
    localStorage.setItem('myk9:clubs:syncPrincipal', 'test-user');
    const { supabase } = await import('@/services/database/supabaseClient');
    vi.mocked(supabase.auth.getSession).mockResolvedValue({
      data: { session: { user: { id: 'test-user' } } },
    } as never);

    table = new ReplicatedClubsTable();
  });

  afterEach(async () => {
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
  });

  describe('Constructor Initialization', () => {
    it('should initialize with table name "clubs"', () => {
      expect(table.getTableName()).toBe('clubs');
    });

    it('should be an instance of ReplicatedClubsTable', () => {
      expect(table).toBeInstanceOf(ReplicatedClubsTable);
    });
  });

  describe('Club CRUD Operations', () => {
    describe('set and get', () => {
      it('should store and retrieve a club', async () => {
        const club: ReplicatedClub = {
          id: 'club-1',
          name: 'Test Dog Club',
          email: 'contact@testdogclub.com',
          phone: '555-1234',
          website: 'https://testdogclub.com',
          address: '123 Main St',
          city: 'Seattle',
          state: 'WA',
          zipCode: '98101',
        };

        await table.set('club-1', club);

        const result = await table.get('club-1');

        expect(result).not.toBeNull();
        expect(result?.id).toBe('club-1');
        expect(result?.name).toBe('Test Dog Club');
        expect(result?.email).toBe('contact@testdogclub.com');
        expect(result?.phone).toBe('555-1234');
      });

      it('should return null for non-existent club', async () => {
        const result = await table.get('nonexistent-club');
        expect(result).toBeNull();
      });

      it('should update existing club', async () => {
        const club: ReplicatedClub = {
          id: 'club-1',
          name: 'Test Dog Club',
          email: 'contact@testdogclub.com',
          phone: '555-1234',
        };

        await table.set('club-1', club);
        await table.set('club-1', { ...club, phone: '555-9999' });

        const result = await table.get('club-1');
        expect(result?.phone).toBe('555-9999');
      });

      it('should handle clubs with all fields populated', async () => {
        const club: ReplicatedClub = {
          id: 'club-1',
          name: 'Complete Dog Club',
          email: 'info@complete.com',
          phone: '555-1234',
          website: 'https://complete.com',
          description: 'A complete dog club for all breeds',
          logoUrl: 'https://complete.com/logo.png',
          address: '123 Main St',
          city: 'Portland',
          state: 'OR',
          zipCode: '97201',
          createdAt: '2024-01-01T00:00:00Z',
          updatedAt: '2024-01-15T12:00:00Z',
        };

        await table.set('club-1', club);

        const result = await table.get('club-1');
        expect(result?.name).toBe('Complete Dog Club');
        expect(result?.description).toBe('A complete dog club for all breeds');
        expect(result?.logoUrl).toBe('https://complete.com/logo.png');
        expect(result?.website).toBe('https://complete.com');
        expect(result?.city).toBe('Portland');
        expect(result?.state).toBe('OR');
        expect(result?.zipCode).toBe('97201');
      });

      it('should handle clubs with minimal fields', async () => {
        const club: ReplicatedClub = {
          id: 'club-1',
          name: 'Minimal Club',
          email: '',
          phone: '',
        };

        await table.set('club-1', club);

        const result = await table.get('club-1');
        expect(result?.name).toBe('Minimal Club');
        expect(result?.email).toBe('');
        expect(result?.phone).toBe('');
        expect(result?.website).toBeUndefined();
        expect(result?.description).toBeUndefined();
      });
    });

    describe('getAll', () => {
      it('should return empty array when no clubs exist', async () => {
        const results = await table.getAll();
        expect(results).toEqual([]);
      });

      it('should return all clubs', async () => {
        const clubs: ReplicatedClub[] = [
          { id: 'club-1', name: 'Club One', email: 'one@club.com', phone: '555-0001' },
          { id: 'club-2', name: 'Club Two', email: 'two@club.com', phone: '555-0002' },
          { id: 'club-3', name: 'Club Three', email: 'three@club.com', phone: '555-0003' },
        ];

        for (const club of clubs) {
          await table.set(club.id, club);
        }

        const results = await table.getAll();
        expect(results).toHaveLength(3);
      });
    });

    describe('delete', () => {
      it('should remove a club from cache', async () => {
        const club: ReplicatedClub = {
          id: 'club-1',
          name: 'Test Club',
          email: 'test@club.com',
          phone: '555-1234',
        };

        await table.set('club-1', club);
        await table.delete('club-1');

        const result = await table.get('club-1');
        expect(result).toBeNull();
      });

      it('should not throw when deleting non-existent club', async () => {
        await expect(table.delete('nonexistent')).resolves.not.toThrow();
      });
    });
  });

  describe('Club-Specific Operations', () => {
    describe('getAllClubs', () => {
      it('should return clubs sorted by name', async () => {
        const clubs: ReplicatedClub[] = [
          { id: 'club-1', name: 'Zebra Club', email: 'z@club.com', phone: '555-0001' },
          { id: 'club-2', name: 'Alpha Club', email: 'a@club.com', phone: '555-0002' },
          { id: 'club-3', name: 'Mango Club', email: 'm@club.com', phone: '555-0003' },
        ];

        for (const club of clubs) {
          await table.set(club.id, club);
        }

        const results = await table.getAllClubs();
        expect(results).toHaveLength(3);
        expect(results[0].name).toBe('Alpha Club');
        expect(results[1].name).toBe('Mango Club');
        expect(results[2].name).toBe('Zebra Club');
      });

      it('should return empty array when no clubs exist', async () => {
        const results = await table.getAllClubs();
        expect(results).toEqual([]);
      });

      it('should handle case-insensitive sorting', async () => {
        const clubs: ReplicatedClub[] = [
          { id: 'club-1', name: 'beta Club', email: 'b@club.com', phone: '555-0001' },
          { id: 'club-2', name: 'Alpha Club', email: 'a@club.com', phone: '555-0002' },
          { id: 'club-3', name: 'gamma Club', email: 'g@club.com', phone: '555-0003' },
        ];

        for (const club of clubs) {
          await table.set(club.id, club);
        }

        const results = await table.getAllClubs();
        expect(results[0].name).toBe('Alpha Club');
        expect(results[1].name).toBe('beta Club');
        expect(results[2].name).toBe('gamma Club');
      });
    });

    describe('getClubById', () => {
      it('should retrieve club by ID successfully', async () => {
        const club: ReplicatedClub = {
          id: 'club-1',
          name: 'Test Club',
          email: 'test@club.com',
          phone: '555-1234',
        };

        await table.set('club-1', club);

        const result = await table.getClubById('club-1');
        expect(result).not.toBeNull();
        expect(result?.id).toBe('club-1');
        expect(result?.name).toBe('Test Club');
      });

      it('should return null for non-existent club', async () => {
        const result = await table.getClubById('nonexistent');
        expect(result).toBeNull();
      });
    });

    describe('searchClubs', () => {
      beforeEach(async () => {
        const clubs: ReplicatedClub[] = [
          {
            id: 'club-1',
            name: 'Seattle Canine Club',
            email: 'info@seattlecanine.com',
            phone: '555-0001',
            city: 'Seattle',
            state: 'WA',
          },
          {
            id: 'club-2',
            name: 'Portland Dog Association',
            email: 'contact@portlanddog.org',
            phone: '555-0002',
            city: 'Portland',
            state: 'OR',
          },
          {
            id: 'club-3',
            name: 'Northwest K9 Club',
            email: 'nw@k9club.com',
            phone: '555-0003',
            city: 'Seattle',
            state: 'WA',
          },
          {
            id: 'club-4',
            name: 'Bay Area Dog Club',
            email: 'info@bayareadog.com',
            phone: '555-0004',
            city: 'San Francisco',
            state: 'CA',
          },
        ];

        for (const club of clubs) {
          await table.set(club.id, club);
        }
      });

      it('should search clubs by name (case-insensitive)', async () => {
        const results = await table.searchClubs('canine');
        expect(results).toHaveLength(1);
        expect(results[0].name).toBe('Seattle Canine Club');
      });

      it('should search clubs by partial name', async () => {
        const results = await table.searchClubs('dog');
        expect(results).toHaveLength(2);
        const names = results.map(c => c.name).sort();
        expect(names).toEqual(['Bay Area Dog Club', 'Portland Dog Association']);
      });

      it('should search clubs by email', async () => {
        const results = await table.searchClubs('nw@k9club.com');
        expect(results).toHaveLength(1);
        expect(results[0].name).toBe('Northwest K9 Club');
      });

      it('should search clubs by email domain', async () => {
        const results = await table.searchClubs('.org');
        expect(results).toHaveLength(1);
        expect(results[0].name).toBe('Portland Dog Association');
      });

      it('should search clubs by city', async () => {
        const results = await table.searchClubs('seattle');
        expect(results).toHaveLength(2);
        const names = results.map(c => c.name).sort();
        expect(names).toEqual(['Northwest K9 Club', 'Seattle Canine Club']);
      });

      it('should return empty array when no matches found', async () => {
        const results = await table.searchClubs('nonexistent');
        expect(results).toEqual([]);
      });

      it('should return results sorted by name', async () => {
        const results = await table.searchClubs('club');
        expect(results.length).toBeGreaterThan(0);

        for (let i = 1; i < results.length; i++) {
          expect(results[i - 1].name.localeCompare(results[i].name)).toBeLessThanOrEqual(0);
        }
      });

      it('should handle special characters in search term', async () => {
        const club: ReplicatedClub = {
          id: 'club-5',
          name: "O'Malley's Dog Club",
          email: 'info@omalleys.com',
          phone: '555-0005',
        };
        await table.set('club-5', club);

        const results = await table.searchClubs("o'malley");
        expect(results).toHaveLength(1);
        expect(results[0].name).toBe("O'Malley's Dog Club");
      });

      it('should handle empty search term', async () => {
        const results = await table.searchClubs('');
        expect(results).toHaveLength(4); // All clubs should match
      });

      it('should search across multiple fields', async () => {
        const results = await table.searchClubs('portland');
        expect(results).toHaveLength(1);
        expect(results[0].name).toBe('Portland Dog Association');
        expect(results[0].city).toBe('Portland');
      });
    });

    describe('updateClub', () => {
      it('should update club with partial data', async () => {
        const club: ReplicatedClub = {
          id: 'club-1',
          name: 'Original Club',
          email: 'original@club.com',
          phone: '555-1234',
          city: 'Seattle',
        };

        await table.set('club-1', club);
        await table.updateClub('club-1', { name: 'Updated Club', phone: '555-9999' });

        const result = await table.get('club-1');
        expect(result?.name).toBe('Updated Club');
        expect(result?.phone).toBe('555-9999');
        expect(result?.email).toBe('original@club.com'); // Unchanged
        expect(result?.city).toBe('Seattle'); // Unchanged
      });

      it('should mark club as pending sync after update', async () => {
        const club: ReplicatedClub = {
          id: 'club-1',
          name: 'Test Club',
          email: 'test@club.com',
          phone: '555-1234',
        };

        await table.set('club-1', club);
        await table.updateClub('club-1', { phone: '555-9999' });

        const result = await table.get('club-1');
        expect(result?._syncStatus).toBe('pending');
      });

      it('should update lastModified timestamp on update', async () => {
        const club: ReplicatedClub = {
          id: 'club-1',
          name: 'Test Club',
          email: 'test@club.com',
          phone: '555-1234',
        };

        await table.set('club-1', club);
        const before = await table.get('club-1');

        await new Promise(resolve => setTimeout(resolve, 10));

        await table.updateClub('club-1', { phone: '555-9999' });
        const after = await table.get('club-1');

        expect(after?._lastModified).toBeDefined();
        expect(after?._lastModified).not.toEqual(before?._lastModified);
      });

      it('should throw error when updating non-existent club', async () => {
        await expect(table.updateClub('nonexistent', { name: 'New Name' })).rejects.toThrow(
          'Club nonexistent not found'
        );
      });

      it('should allow updating all mutable fields', async () => {
        const club: ReplicatedClub = {
          id: 'club-1',
          name: 'Original Club',
          email: 'original@club.com',
          phone: '555-1234',
        };

        await table.set('club-1', club);

        await table.updateClub('club-1', {
          name: 'Updated Club',
          email: 'updated@club.com',
          phone: '555-9999',
          website: 'https://updated.com',
          description: 'Updated description',
          logoUrl: 'https://updated.com/logo.png',
          address: '456 New St',
          city: 'Portland',
          state: 'OR',
          zipCode: '97201',
        });

        const result = await table.get('club-1');
        expect(result?.name).toBe('Updated Club');
        expect(result?.email).toBe('updated@club.com');
        expect(result?.phone).toBe('555-9999');
        expect(result?.website).toBe('https://updated.com');
        expect(result?.description).toBe('Updated description');
        expect(result?.logoUrl).toBe('https://updated.com/logo.png');
        expect(result?.address).toBe('456 New St');
        expect(result?.city).toBe('Portland');
        expect(result?.state).toBe('OR');
        expect(result?.zipCode).toBe('97201');
      });
    });

    describe('createClub', () => {
      it('should create new club with generated ID', async () => {
        const newClubData: Omit<ReplicatedClub, 'id'> = {
          name: 'New Dog Club',
          email: 'new@club.com',
          phone: '555-1234',
          city: 'Seattle',
          state: 'WA',
        };

        const result = await table.createClub(newClubData);

        expect(result.id).toBeDefined();
        expect(result.name).toBe('New Dog Club');
        expect(result.email).toBe('new@club.com');
        expect(result._version).toBe(1);
        expect(result._syncStatus).toBe('pending');
        expect(result._localOnly).toBe(true);
      });

      it('should set lastModified timestamp on create', async () => {
        const result = await table.createClub({
          name: 'Test Club',
          email: 'test@club.com',
          phone: '555-1234',
        });

        expect(result._lastModified).toBeInstanceOf(Date);
      });

      it('should store created club in cache', async () => {
        const result = await table.createClub({
          name: 'Test Club',
          email: 'test@club.com',
          phone: '555-1234',
        });

        const cached = await table.get(result.id);
        expect(cached).not.toBeNull();
        expect(cached?.name).toBe('Test Club');
      });

      it('should create club with all optional fields', async () => {
        const result = await table.createClub({
          name: 'Complete Club',
          email: 'complete@club.com',
          phone: '555-1234',
          website: 'https://complete.com',
          description: 'A complete club',
          logoUrl: 'https://complete.com/logo.png',
          address: '123 Main St',
          city: 'Seattle',
          state: 'WA',
          zipCode: '98101',
        });

        expect(result.website).toBe('https://complete.com');
        expect(result.description).toBe('A complete club');
        expect(result.logoUrl).toBe('https://complete.com/logo.png');
        expect(result.address).toBe('123 Main St');
        expect(result.zipCode).toBe('98101');
      });

      it('should generate unique IDs for multiple clubs', async () => {
        const club1 = await table.createClub({
          name: 'Club 1',
          email: 'club1@test.com',
          phone: '555-0001',
        });

        const club2 = await table.createClub({
          name: 'Club 2',
          email: 'club2@test.com',
          phone: '555-0002',
        });

        expect(club1.id).not.toBe(club2.id);
      });
    });
  });

  describe('Sync Operations', () => {
    let supabaseMock: { from: ReturnType<typeof vi.fn> };

    beforeEach(async () => {
      const { supabase } = await import('@/services/database/supabaseClient');
      supabaseMock = supabase as unknown as { from: ReturnType<typeof vi.fn> };
    });

    it('should sync successfully with no remote changes', async () => {
      const mockQueryChain = {
        data: [],
        error: null,
      };

      const mockOrder = vi.fn().mockResolvedValue(mockQueryChain);
      const mockGt = vi.fn().mockReturnValue({ order: mockOrder });
      const mockIs = vi.fn().mockReturnValue({ gt: mockGt });
      const mockSelect = vi.fn().mockReturnValue({ is: mockIs });

      vi.mocked(supabaseMock.from).mockReturnValue({
        select: mockSelect,
      });

      const result = await table.sync();

      expect(result.success).toBe(true);
      expect(result.tableName).toBe('clubs');
      expect(result.rowsAffected).toBe(0);
    });

    it('should sync new clubs from remote', async () => {
      const remoteClubs = [
        {
          id: 'club-1',
          name: 'Seattle Dog Club',
          email: 'info@seattledog.com',
          phone: '555-1234',
          website: 'https://seattledog.com',
          description: 'A dog club in Seattle',
          logo_url: 'https://seattledog.com/logo.png',
          address: '123 Main St',
          city: 'Seattle',
          state: 'WA',
          zip_code: '98101',
          created_at: '2024-01-01T00:00:00Z',
          updated_at: '2024-01-15T12:00:00Z',
          deleted_at: null,
          deleted_by: null,
        },
      ];

      const mockQueryChain = {
        data: remoteClubs,
        error: null,
      };

      const mockOrder = vi.fn().mockResolvedValue(mockQueryChain);
      const mockGt = vi.fn().mockReturnValue({ order: mockOrder });
      const mockIs = vi.fn().mockReturnValue({ gt: mockGt });
      const mockSelect = vi.fn().mockReturnValue({ is: mockIs });

      vi.mocked(supabaseMock.from).mockReturnValue({
        select: mockSelect,
      });

      const result = await table.sync();

      expect(result.success).toBe(true);
      expect(result.rowsAffected).toBe(1);

      const club = await table.get('club-1');
      expect(club).not.toBeNull();
      expect(club?.name).toBe('Seattle Dog Club');
      expect(club?.email).toBe('info@seattledog.com');
      expect(club?.logoUrl).toBe('https://seattledog.com/logo.png');
      expect(club?.city).toBe('Seattle');
      expect(club?.state).toBe('WA');
      expect(club?.zipCode).toBe('98101');
    });

    it('should resolve conflicts during sync', async () => {
      const localClub: ReplicatedClub = {
        id: 'club-1',
        name: 'Local Club Name',
        email: 'local@club.com',
        phone: '555-1234',
        city: 'Seattle',
      };
      await table.set('club-1', localClub);

      const remoteClubs = [
        {
          id: 'club-1',
          name: 'Remote Club Name',
          email: 'remote@club.com',
          phone: '555-9999',
          city: 'Portland',
          updated_at: new Date(Date.now() + 1000).toISOString(),
          deleted_at: null,
        },
      ];

      const mockQueryChain = {
        data: remoteClubs,
        error: null,
      };

      const mockOrder = vi.fn().mockResolvedValue(mockQueryChain);
      const mockGt = vi.fn().mockReturnValue({ order: mockOrder });
      const mockIs = vi.fn().mockReturnValue({ gt: mockGt });
      const mockSelect = vi.fn().mockReturnValue({ is: mockIs });

      vi.mocked(supabaseMock.from).mockReturnValue({
        select: mockSelect,
      });

      const result = await table.sync();

      expect(result.success).toBe(true);
      expect(result.conflictsResolved).toBe(1);

      const club = await table.get('club-1');
      expect(club?.name).toBe('Remote Club Name');
      expect(club?.email).toBe('remote@club.com');
      expect(club?.phone).toBe('555-9999');
      expect(club?.city).toBe('Portland');
    });

    it('should handle sync errors gracefully', async () => {
      const mockQueryChain = {
        data: null,
        error: { message: 'Network error' },
      };

      const mockOrder = vi.fn().mockResolvedValue(mockQueryChain);
      const mockGt = vi.fn().mockReturnValue({ order: mockOrder });
      const mockIs = vi.fn().mockReturnValue({ gt: mockGt });
      const mockSelect = vi.fn().mockReturnValue({ is: mockIs });

      vi.mocked(supabaseMock.from).mockReturnValue({
        select: mockSelect,
      });

      const result = await table.sync();

      expect(result.success).toBe(false);
      expect(result.error).toBe(
        "We couldn't refresh saved show data. You can keep using the saved copy while we try again."
      );
    });

    it('should exclude soft-deleted clubs during sync', async () => {
      const remoteClubs = [
        {
          id: 'club-1',
          name: 'Active Club',
          email: 'active@club.com',
          phone: '555-1234',
          updated_at: '2024-01-15T12:00:00Z',
          deleted_at: null,
        },
      ];

      const mockQueryChain = {
        data: remoteClubs,
        error: null,
      };

      const mockOrder = vi.fn().mockResolvedValue(mockQueryChain);
      const mockGt = vi.fn().mockReturnValue({ order: mockOrder });
      const mockIs = vi.fn().mockReturnValue({ gt: mockGt });
      const mockSelect = vi.fn().mockReturnValue({ is: mockIs });

      vi.mocked(supabaseMock.from).mockReturnValue({
        select: mockSelect,
      });

      await table.sync();

      expect(mockIs).toHaveBeenCalledWith('deleted_at', null);
    });

    it('should update sync metadata after successful sync', async () => {
      const mockQueryChain = {
        data: [],
        error: null,
      };

      const mockOrder = vi.fn().mockResolvedValue(mockQueryChain);
      const mockGt = vi.fn().mockReturnValue({ order: mockOrder });
      const mockIs = vi.fn().mockReturnValue({ gt: mockGt });
      const mockSelect = vi.fn().mockReturnValue({ is: mockIs });

      vi.mocked(supabaseMock.from).mockReturnValue({
        select: mockSelect,
      });

      const beforeSync = Date.now();
      await table.sync();
      const afterSync = Date.now();

      const metadata = await table.getSyncMetadata();
      // Full sync stamps lastFullSyncAt with the client clock; the incremental
      // watermark is server-derived and stays 0 on an empty fetch.
      expect(metadata?.lastFullSyncAt).toBeGreaterThanOrEqual(beforeSync);
      expect(metadata?.lastFullSyncAt).toBeLessThanOrEqual(afterSync);
      expect(metadata?.syncStatus).toBe('idle');
    });

    it('should perform incremental sync based on lastSyncedAt', async () => {
      await table.updateSyncMetadata({
        lastIncrementalSyncAt: Date.now() - 60000,
        syncStatus: 'idle',
      });

      const mockQueryChain = {
        data: [],
        error: null,
      };

      const mockOrder = vi.fn().mockResolvedValue(mockQueryChain);
      const mockGt = vi.fn().mockReturnValue({ order: mockOrder });
      const mockIs = vi.fn().mockReturnValue({ gt: mockGt });
      const mockSelect = vi.fn().mockReturnValue({ is: mockIs });

      vi.mocked(supabaseMock.from).mockReturnValue({
        select: mockSelect,
      });

      await table.sync();

      expect(mockGt).toHaveBeenCalled();
      const gtArg = mockGt.mock.calls[0][1];
      expect(typeof gtArg).toBe('string');
    });

    it('should perform full sync when cache is empty', async () => {
      const mockQueryChain = {
        data: [],
        error: null,
      };

      const mockOrder = vi.fn().mockResolvedValue(mockQueryChain);
      const mockGt = vi.fn().mockReturnValue({ order: mockOrder });
      const mockIs = vi.fn().mockReturnValue({ gt: mockGt });
      const mockSelect = vi.fn().mockReturnValue({ is: mockIs });

      vi.mocked(supabaseMock.from).mockReturnValue({
        select: mockSelect,
      });

      await table.sync();

      expect(mockGt).toHaveBeenCalledWith('updated_at', expect.any(String));
    });

    // MYK9-572 round 2 (P1-1): BrowseClubsPage is a public route and calls
    // ensureClubsReady({force:true}) SIGNED OUT — pruning as anon would
    // delete a secretary's own unauthorized club from the device-wide
    // replica. sync() must never call reconcileVisibility while anon.
    describe('anon session skips reconcileVisibility', () => {
      function mockRemoteRows(rows: unknown[] = []) {
        const mockOrder = vi.fn().mockResolvedValue({ data: rows, error: null });
        const mockGt = vi.fn().mockReturnValue({ order: mockOrder });
        const mockIs = vi.fn().mockReturnValue({ gt: mockGt });
        const mockSelect = vi.fn().mockReturnValue({ is: mockIs });
        vi.mocked(supabaseMock.from).mockReturnValue({ select: mockSelect });
      }

      it('does not prune when there is no authenticated session', async () => {
        const { supabase } = await import('@/services/database/supabaseClient');
        vi.mocked(supabase.auth.getSession).mockResolvedValueOnce({
          data: { session: null },
        } as never);
        mockRemoteRows();

        const reconcileSpy = vi.spyOn(table, 'reconcileVisibility');

        const result = await table.sync();

        expect(result.success).toBe(true);
        expect(reconcileSpy).not.toHaveBeenCalled();
      });

      it('does prune when there IS an authenticated session', async () => {
        const { supabase } = await import('@/services/database/supabaseClient');
        vi.mocked(supabase.auth.getSession).mockResolvedValueOnce({
          data: { session: { user: { id: 'u1' } } },
        } as never);
        mockRemoteRows();

        const reconcileSpy = vi.spyOn(table, 'reconcileVisibility').mockResolvedValue(0);

        await table.sync();

        expect(reconcileSpy).toHaveBeenCalledTimes(1);
      });

      // MYK9-572 round 4 (P1-2): a Supabase ANONYMOUS session (the at-show
      // passcode flow) carries a real `session.user`, so `!!session` alone
      // treated it as authenticated — this must be excluded the same as a
      // null session, not just a missing user.
      it('does not prune when the session is anonymous (is_anonymous: true)', async () => {
        const { supabase } = await import('@/services/database/supabaseClient');
        vi.mocked(supabase.auth.getSession).mockResolvedValueOnce({
          data: { session: { user: { id: 'anon-device-1', is_anonymous: true } } },
        } as never);
        mockRemoteRows();

        const reconcileSpy = vi.spyOn(table, 'reconcileVisibility');

        const result = await table.sync();

        expect(result.success).toBe(true);
        expect(reconcileSpy).not.toHaveBeenCalled();
      });
    });

    // MYK9-572 round 2 (P1-1): a visibility EXPANSION (a pruned club becomes
    // visible again) has no incremental-sync signal, so a prune — or a
    // sign-in transition — must force the NEXT sync to be a full re-fetch.
    describe('forces a full resync after a prune, and on sign-in', () => {
      // Round 4 (P3-3): reconcileVisibility now makes a `count: 'exact',
      // head: true` probe before its id fetch, as a THIRD distinct query
      // shape sharing this same mocked `from()` alongside fetchRemoteRows'
      // `.select('*').is().gt().order()` and the id fetch's
      // `.select('id').is().order().limit()` (paged until an empty page). Dispatch on the presence of the
      // `head` option so all three keep working through one mock.
      function mockSyncAndReconcile(remoteRows: unknown[], liveIds: { id: string }[]) {
        const delta = pagedChain(remoteRows);
        const ids = pagedChain(liveIds);
        const countIs = vi.fn().mockResolvedValue({ count: liveIds.length, error: null });
        const mockSelect = vi
          .fn()
          .mockImplementation((col: string, opts?: { head?: boolean }) =>
            opts?.head ? { is: countIs } : col === 'id' ? ids.chain : delta.chain
          );
        vi.mocked(supabaseMock.from).mockReturnValue({ select: mockSelect });
        return { mockGt: delta.mockGt };
      }

      it('passes forceFullSync on the sync AFTER one that pruned a row', async () => {
        const { supabase } = await import('@/services/database/supabaseClient');
        vi.mocked(supabase.auth.getSession).mockResolvedValue({
          data: { session: { user: { id: 'u1' } } },
        } as never);

        // A local row that is about to fall out of the (mocked) live id set.
        await table.set('club-revoked', {
          id: 'club-revoked',
          name: 'Revoked Club',
          email: 'revoked@club.com',
          phone: '555-0000',
        });
        // Keep the replica non-empty independent of club-revoked so the
        // FIRST call's forceFullSync comes only from the flag/transition
        // logic under test, not the "empty replica" heuristic.
        await table.set('club-kept', {
          id: 'club-kept',
          name: 'Kept Club',
          email: 'kept@club.com',
          phone: '555-1111',
        });
        await table.updateSyncMetadata({ lastIncrementalSyncAt: Date.now() - 60000 });

        // Call 1: reconcileVisibility's live id set excludes club-revoked, pruning it.
        mockSyncAndReconcile([], [{ id: 'club-kept' }]);
        await table.sync();
        expect(await table.get('club-revoked')).toBeNull();

        // Call 2: nothing left to prune, but the flag from call 1 should
        // force this fetch to use since=epoch-0, not the incremental watermark.
        const { mockGt } = mockSyncAndReconcile([], [{ id: 'club-kept' }]);
        await table.sync();

        expect(mockGt).toHaveBeenCalledWith('updated_at', new Date(0).toISOString());
      });

      it('passes forceFullSync on the first sync after a null->authenticated transition', async () => {
        const { supabase } = await import('@/services/database/supabaseClient');
        await table.set('club-kept', {
          id: 'club-kept',
          name: 'Kept Club',
          email: 'kept@club.com',
          phone: '555-1111',
        });
        await table.updateSyncMetadata({ lastIncrementalSyncAt: Date.now() - 60000 });

        // Call 1: anon.
        vi.mocked(supabase.auth.getSession).mockResolvedValueOnce({
          data: { session: null },
        } as never);
        mockSyncAndReconcile([], []);
        await table.sync();

        // Call 2: now signed in — this is the transition.
        vi.mocked(supabase.auth.getSession).mockResolvedValueOnce({
          data: { session: { user: { id: 'u1' } } },
        } as never);
        const { mockGt } = mockSyncAndReconcile([], [{ id: 'club-kept' }]);
        await table.sync();

        expect(mockGt).toHaveBeenCalledWith('updated_at', new Date(0).toISOString());
      });

      // MYK9-572 round 4 (P1-2): an anonymous session (is_anonymous: true) is
      // principal null, same as no session — signing in for real afterwards
      // must still be treated as a null->user transition and force a full
      // resync, not be masked by the anon session's truthy `session.user`.
      it('passes forceFullSync on the first sync after an anonymous->authenticated transition', async () => {
        const { supabase } = await import('@/services/database/supabaseClient');
        await table.set('club-kept', {
          id: 'club-kept',
          name: 'Kept Club',
          email: 'kept@club.com',
          phone: '555-1111',
        });
        await table.updateSyncMetadata({ lastIncrementalSyncAt: Date.now() - 60000 });

        // Call 1: anonymous session (at-show passcode flow).
        vi.mocked(supabase.auth.getSession).mockResolvedValueOnce({
          data: { session: { user: { id: 'anon-device-1', is_anonymous: true } } },
        } as never);
        mockSyncAndReconcile([], []);
        await table.sync();

        // Call 2: now signed in for real — this is the transition.
        vi.mocked(supabase.auth.getSession).mockResolvedValueOnce({
          data: { session: { user: { id: 'u1' } } },
        } as never);
        const { mockGt } = mockSyncAndReconcile([], [{ id: 'club-kept' }]);
        await table.sync();

        expect(mockGt).toHaveBeenCalledWith('updated_at', new Date(0).toISOString());
      });

      // MYK9-572 round 4 (P1-2): a device shared between two signed-in
      // accounts (userA signs out, userB signs in) must heal exactly like a
      // sign-in from anon — the incremental path has no signal for a club
      // newly visible only to userB.
      it('passes forceFullSync on the first sync after a userA->userB transition', async () => {
        const { supabase } = await import('@/services/database/supabaseClient');
        await table.set('club-kept', {
          id: 'club-kept',
          name: 'Kept Club',
          email: 'kept@club.com',
          phone: '555-1111',
        });
        await table.updateSyncMetadata({ lastIncrementalSyncAt: Date.now() - 60000 });

        // Call 1: userA.
        vi.mocked(supabase.auth.getSession).mockResolvedValueOnce({
          data: { session: { user: { id: 'userA' } } },
        } as never);
        mockSyncAndReconcile([], [{ id: 'club-kept' }]);
        await table.sync();

        // Call 2: userB signs in on the same device — this is the transition.
        vi.mocked(supabase.auth.getSession).mockResolvedValueOnce({
          data: { session: { user: { id: 'userB' } } },
        } as never);
        const { mockGt } = mockSyncAndReconcile([], [{ id: 'club-kept' }]);
        await table.sync();

        expect(mockGt).toHaveBeenCalledWith('updated_at', new Date(0).toISOString());
      });

      // MYK9-2158 / MYK9-2168: the replica holds one account's clubs. After a reload a
      // different account starts from an empty replica and a full sync, so a row only
      // the previous account could see is gone and an old, never-changed club the new
      // account can see arrives.
      async function signInAs(id: string) {
        const { supabase } = await import('@/services/database/supabaseClient');
        vi.mocked(supabase.auth.getSession).mockResolvedValueOnce({
          data: { session: { user: { id } } },
        } as never);
      }
      const seedClub = (id: string, name: string) =>
        table.set(id, { id, name, email: `${id}@club.com`, phone: '555-1111' });
      const oldServerRow = (id: string, name: string) => ({
        id,
        name,
        email: `${id}@club.com`,
        phone: '555-1111',
        updated_at: '2020-01-01T00:00:00.000Z',
        deleted_at: null,
      });

      it("after a reload as another account: the first account's clubs are gone and the new one's old club arrives", async () => {
        await signInAs('userA');
        mockSyncAndReconcile([oldServerRow('club-a-only', 'A Only')], [{ id: 'club-a-only' }]);
        await table.sync();
        expect(localStorage.getItem('myk9:clubs:syncPrincipal')).toBe('userA');
        expect(await table.get('club-a-only')).not.toBeNull();
        await table.updateSyncMetadata({ lastIncrementalSyncAt: Date.now() - 60000 });

        const reloaded = new ReplicatedClubsTable();
        await signInAs('userB');
        const { mockGt } = mockSyncAndReconcile(
          [oldServerRow('club-b-old', 'B Old')],
          [{ id: 'club-b-old' }]
        );
        await reloaded.sync();

        expect(mockGt).toHaveBeenCalledWith('updated_at', new Date(0).toISOString());
        expect(await reloaded.get('club-a-only')).toBeNull();
        expect(await reloaded.get('club-b-old')).not.toBeNull();
        expect(localStorage.getItem('myk9:clubs:syncPrincipal')).toBe('userB');
      });

      it('after a reload as the same account: rows stay and the sync is incremental', async () => {
        await signInAs('userA');
        mockSyncAndReconcile([oldServerRow('club-kept', 'Kept Club')], [{ id: 'club-kept' }]);
        await table.sync();
        await table.updateSyncMetadata({ lastIncrementalSyncAt: Date.now() - 60000 });

        const reloaded = new ReplicatedClubsTable();
        await signInAs('userA');
        const { mockGt } = mockSyncAndReconcile([], [{ id: 'club-kept' }]);
        await reloaded.sync();

        expect(mockGt).not.toHaveBeenCalledWith('updated_at', new Date(0).toISOString());
        expect(await reloaded.get('club-kept')).not.toBeNull();
      });

      it('with no recorded account the replica is emptied once, then synced in full', async () => {
        localStorage.removeItem('myk9:clubs:syncPrincipal');
        await seedClub('club-unknown', 'Unknown Filler');
        await table.updateSyncMetadata({ lastIncrementalSyncAt: Date.now() - 60000 });
        await signInAs('userA');
        const { mockGt } = mockSyncAndReconcile([], []);
        await table.sync();

        expect(mockGt).toHaveBeenCalledWith('updated_at', new Date(0).toISOString());
        expect(await table.get('club-unknown')).toBeNull();
        expect(localStorage.getItem('myk9:clubs:syncPrincipal')).toBe('userA');
      });

      it('an unreadable session (offline) never empties the replica', async () => {
        const { supabase } = await import('@/services/database/supabaseClient');
        await seedClub('club-kept', 'Kept Club');
        localStorage.setItem('myk9:clubs:syncPrincipal', 'userA');
        vi.mocked(supabase.auth.getSession).mockResolvedValueOnce({
          data: { session: null },
        } as never);
        mockSyncAndReconcile([], []);
        await table.sync();

        expect(await table.get('club-kept')).not.toBeNull();
        expect(localStorage.getItem('myk9:clubs:syncPrincipal')).toBe('userA');
      });

      it('sign-out empties the replica and forgets the account, but keeps unsent local work', async () => {
        await seedClub('club-synced', 'Synced');
        await table.updateSyncMetadata({ lastIncrementalSyncAt: Date.now() - 60000 });
        localStorage.setItem('myk9:clubs:syncPrincipal', 'userA');
        const unsent = await table.createClub({
          name: 'Unsent',
          email: 'u@club.com',
          phone: '1',
        });
        // The seeded row counts as synced: only the created one has unsent work.
        await table.resetForSignOut();

        expect(await table.get('club-synced')).toBeNull();
        expect(await table.get(unsent.id)).not.toBeNull();
        expect(localStorage.getItem('myk9:clubs:syncPrincipal')).toBeNull();
        expect((await table.getSyncMetadata())?.lastIncrementalSyncAt ?? 0).toBe(0);
      });

      // MYK9-572 round 4 (P3-4): a failed sync must not consume the pending
      // force flag — the next attempt should still force a full resync
      // rather than silently reverting to incremental.
      it('keeps _forceFullSyncNext pending across a failed sync', async () => {
        const { supabase } = await import('@/services/database/supabaseClient');
        vi.mocked(supabase.auth.getSession).mockResolvedValue({
          data: { session: { user: { id: 'u1' } } },
        } as never);

        await table.set('club-revoked', {
          id: 'club-revoked',
          name: 'Revoked Club',
          email: 'revoked@club.com',
          phone: '555-0000',
        });
        await table.set('club-kept', {
          id: 'club-kept',
          name: 'Kept Club',
          email: 'kept@club.com',
          phone: '555-1111',
        });
        await table.updateSyncMetadata({ lastIncrementalSyncAt: Date.now() - 60000 });

        // Call 1: prunes club-revoked, setting _forceFullSyncNext.
        mockSyncAndReconcile([], [{ id: 'club-kept' }]);
        await table.sync();
        expect(await table.get('club-revoked')).toBeNull();

        // Call 2: the remote fetch itself fails.
        const mockOrder = vi.fn().mockResolvedValue({
          data: null,
          error: { message: 'Network error' },
        });
        const mockGt = vi.fn().mockReturnValue({ order: mockOrder });
        const mockIs = vi.fn().mockReturnValue({ gt: mockGt });
        const mockSelect = vi.fn().mockReturnValue({ is: mockIs });
        vi.mocked(supabase.from).mockReturnValue({ select: mockSelect } as never);

        const failedResult = await table.sync();
        expect(failedResult.success).toBe(false);

        // Call 3: succeeds — the pending force from call 1 must still apply,
        // since call 2 never consumed it.
        const { mockGt: mockGtCall3 } = mockSyncAndReconcile([], [{ id: 'club-kept' }]);
        await table.sync();

        expect(mockGtCall3).toHaveBeenCalledWith('updated_at', new Date(0).toISOString());
      });
    });

    it('should handle multiple clubs in single sync', async () => {
      const remoteClubs = [
        {
          id: 'club-1',
          name: 'Club One',
          email: 'one@club.com',
          phone: '555-0001',
          updated_at: '2024-01-15T12:00:00Z',
          deleted_at: null,
        },
        {
          id: 'club-2',
          name: 'Club Two',
          email: 'two@club.com',
          phone: '555-0002',
          updated_at: '2024-01-15T12:01:00Z',
          deleted_at: null,
        },
        {
          id: 'club-3',
          name: 'Club Three',
          email: 'three@club.com',
          phone: '555-0003',
          updated_at: '2024-01-15T12:02:00Z',
          deleted_at: null,
        },
      ];

      const mockQueryChain = {
        data: remoteClubs,
        error: null,
      };

      const mockOrder = vi.fn().mockResolvedValue(mockQueryChain);
      const mockGt = vi.fn().mockReturnValue({ order: mockOrder });
      const mockIs = vi.fn().mockReturnValue({ gt: mockGt });
      const mockSelect = vi.fn().mockReturnValue({ is: mockIs });

      vi.mocked(supabaseMock.from).mockReturnValue({
        select: mockSelect,
      });

      const result = await table.sync();

      expect(result.success).toBe(true);
      expect(result.rowsAffected).toBe(3);

      const allClubs = await table.getAll();
      expect(allClubs).toHaveLength(3);
    });
  });

  describe('Conflict Resolution', () => {
    it('should resolve conflict with server-wins strategy', async () => {
      const localClub: ReplicatedClub = {
        id: 'club-1',
        name: 'Local Name',
        email: 'local@club.com',
        phone: '555-1234',
        city: 'Seattle',
      };

      const remoteClub: ReplicatedClub = {
        id: 'club-1',
        name: 'Remote Name',
        email: 'remote@club.com',
        phone: '555-9999',
        city: 'Portland',
      };

      const resolveConflict = (
        table as unknown as {
          resolveConflict(local: ReplicatedClub, remote: ReplicatedClub): ReplicatedClub;
        }
      ).resolveConflict.bind(table);
      const resolved = resolveConflict(localClub, remoteClub);

      expect(resolved).toBe(remoteClub);
      expect(resolved.name).toBe('Remote Name');
      expect(resolved.email).toBe('remote@club.com');
      expect(resolved.phone).toBe('555-9999');
      expect(resolved.city).toBe('Portland');
    });

    it('should always prefer remote data in conflicts', async () => {
      const local: ReplicatedClub = {
        id: 'club-1',
        name: 'Local',
        email: 'local@club.com',
        phone: '555-1111',
        website: 'https://local.com',
        description: 'Local description',
      };

      const remote: ReplicatedClub = {
        id: 'club-1',
        name: 'Remote',
        email: 'remote@club.com',
        phone: '555-9999',
      };

      const resolveConflict2 = (
        table as unknown as {
          resolveConflict(local: ReplicatedClub, remote: ReplicatedClub): ReplicatedClub;
        }
      ).resolveConflict.bind(table);
      const resolved = resolveConflict2(local, remote);

      expect(resolved).toBe(remote);
      expect(resolved.name).toBe('Remote');
      expect(resolved.email).toBe('remote@club.com');
      expect(resolved.website).toBeUndefined();
      expect(resolved.description).toBeUndefined();
    });
  });

  describe('Data Transformation', () => {
    it('should transform database row to club with camelCase fields', async () => {
      const remoteClub = {
        id: 'club-1',
        name: 'Test Club',
        email: 'test@club.com',
        phone: '555-1234',
        website: 'https://test.com',
        description: 'Test description',
        logo_url: 'https://test.com/logo.png',
        address: '123 Main St',
        city: 'Seattle',
        state: 'WA',
        zip_code: '98101',
        created_at: '2024-01-01T00:00:00Z',
        updated_at: '2024-01-15T12:00:00Z',
        deleted_at: null,
      };

      const mockQueryChain = {
        data: [remoteClub],
        error: null,
      };

      const mockOrder = vi.fn().mockResolvedValue(mockQueryChain);
      const mockGt = vi.fn().mockReturnValue({ order: mockOrder });
      const mockIs = vi.fn().mockReturnValue({ gt: mockGt });
      const mockSelect = vi.fn().mockReturnValue({ is: mockIs });

      const { supabase } = await import('@/services/database/supabaseClient');
      vi.mocked(supabase.from).mockReturnValue(
        fromAny({
          select: mockSelect,
        })
      );

      await table.sync();

      const club = await table.get('club-1');
      expect(club?.name).toBe('Test Club');
      expect(club?.email).toBe('test@club.com');
      expect(club?.phone).toBe('555-1234');
      expect(club?.website).toBe('https://test.com');
      expect(club?.description).toBe('Test description');
      expect(club?.logoUrl).toBe('https://test.com/logo.png');
      expect(club?.address).toBe('123 Main St');
      expect(club?.city).toBe('Seattle');
      expect(club?.state).toBe('WA');
      expect(club?.zipCode).toBe('98101');
      expect(club?.createdAt).toBe('2024-01-01T00:00:00Z');
      expect(club?.updatedAt).toBe('2024-01-15T12:00:00Z');
    });

    it('should handle null/undefined fields gracefully', async () => {
      const remoteClub = {
        id: 'club-1',
        name: 'Minimal Club',
        email: null,
        phone: null,
        website: null,
        description: null,
        logo_url: null,
        address: null,
        city: null,
        state: null,
        zip_code: null,
        created_at: null,
        updated_at: '2024-01-15T12:00:00Z',
        deleted_at: null,
      };

      const mockQueryChain = {
        data: [remoteClub],
        error: null,
      };

      const mockOrder = vi.fn().mockResolvedValue(mockQueryChain);
      const mockGt = vi.fn().mockReturnValue({ order: mockOrder });
      const mockIs = vi.fn().mockReturnValue({ gt: mockGt });
      const mockSelect = vi.fn().mockReturnValue({ is: mockIs });

      const { supabase } = await import('@/services/database/supabaseClient');
      vi.mocked(supabase.from).mockReturnValue(
        fromAny({
          select: mockSelect,
        })
      );

      await table.sync();

      const club = await table.get('club-1');
      expect(club?.name).toBe('Minimal Club');
      expect(club?.email).toBe('');
      expect(club?.phone).toBe('');
      expect(club?.website).toBeUndefined();
      expect(club?.description).toBeUndefined();
      expect(club?.logoUrl).toBeUndefined();
      expect(club?.address).toBeUndefined();
      expect(club?.city).toBeUndefined();
      expect(club?.state).toBeUndefined();
      expect(club?.zipCode).toBeUndefined();
      expect(club?.createdAt).toBeUndefined();
      expect(club?.updatedAt).toBe('2024-01-15T12:00:00Z');
    });

    it('should convert empty strings to empty strings for required fields', async () => {
      const remoteClub = {
        id: 'club-1',
        name: 'Test Club',
        email: '',
        phone: '',
        updated_at: '2024-01-15T12:00:00Z',
        deleted_at: null,
      };

      const mockQueryChain = {
        data: [remoteClub],
        error: null,
      };

      const mockOrder = vi.fn().mockResolvedValue(mockQueryChain);
      const mockGt = vi.fn().mockReturnValue({ order: mockOrder });
      const mockIs = vi.fn().mockReturnValue({ gt: mockGt });
      const mockSelect = vi.fn().mockReturnValue({ is: mockIs });

      const { supabase } = await import('@/services/database/supabaseClient');
      vi.mocked(supabase.from).mockReturnValue(
        fromAny({
          select: mockSelect,
        })
      );

      await table.sync();

      const club = await table.get('club-1');
      expect(club?.email).toBe('');
      expect(club?.phone).toBe('');
    });
  });

  describe('Cache Management', () => {
    it('should get cache statistics', async () => {
      const clubs: ReplicatedClub[] = [
        { id: 'club-1', name: 'Club One', email: 'one@club.com', phone: '555-0001' },
        { id: 'club-2', name: 'Club Two', email: 'two@club.com', phone: '555-0002' },
        { id: 'club-3', name: 'Club Three', email: 'three@club.com', phone: '555-0003' },
      ];

      for (const club of clubs) {
        await table.set(club.id, club);
      }

      const stats = await table.getCacheStats();

      expect(stats.rowCount).toBe(3);
      expect(stats.sizeBytes).toBeGreaterThan(0);
      expect(stats.sizeMB).toBeGreaterThan(0);
    });

    it('should clear cache', async () => {
      const clubs: ReplicatedClub[] = [
        { id: 'club-1', name: 'Club One', email: 'one@club.com', phone: '555-0001' },
        { id: 'club-2', name: 'Club Two', email: 'two@club.com', phone: '555-0002' },
      ];

      for (const club of clubs) {
        await table.set(club.id, club);
      }

      await table.clearCache();

      const results = await table.getAll();
      expect(results).toEqual([]);
    });

    it('should track dirty clubs after updates', async () => {
      const club: ReplicatedClub = {
        id: 'club-1',
        name: 'Test Club',
        email: 'test@club.com',
        phone: '555-1234',
      };

      await table.set('club-1', club);
      await table.updateClub('club-1', { phone: '555-9999' });

      const stats = await table.getCacheStats();
      expect(stats.dirtyCount).toBeGreaterThanOrEqual(1);
    });
  });

  describe('Subscription and Reactivity', () => {
    it('should notify subscribers on data changes', async () => {
      const callback = vi.fn();
      table.subscribe(callback);

      await new Promise(resolve => setTimeout(resolve, 50));

      callback.mockClear();

      await table.set('club-1', { id: 'club-1', name: 'Test', email: '', phone: '' });

      await new Promise(resolve => setTimeout(resolve, 200));

      expect(callback).toHaveBeenCalled();
    });

    it('should unsubscribe correctly', async () => {
      const callback = vi.fn();
      const unsubscribe = table.subscribe(callback);

      await new Promise(resolve => setTimeout(resolve, 50));

      unsubscribe();
      callback.mockClear();

      await table.set('club-1', { id: 'club-1', name: 'Test', email: '', phone: '' });

      await new Promise(resolve => setTimeout(resolve, 200));

      expect(callback).not.toHaveBeenCalled();
    });
  });

  describe('Edge Cases and Error Handling', () => {
    it('should handle clubs with all optional fields undefined', async () => {
      const minimalClub: ReplicatedClub = {
        id: 'club-1',
        name: 'Minimal Club',
        email: '',
        phone: '',
      };

      await table.set('club-1', minimalClub);

      const result = await table.get('club-1');
      expect(result).not.toBeNull();
      expect(result?.id).toBe('club-1');
      expect(result?.name).toBe('Minimal Club');
    });

    it('should handle concurrent updates to same club', async () => {
      const club: ReplicatedClub = {
        id: 'club-1',
        name: 'Test Club',
        email: 'test@club.com',
        phone: '555-1234',
      };

      await table.set('club-1', club);

      const updates = [
        table.updateClub('club-1', { phone: '555-1111' }),
        table.updateClub('club-1', { phone: '555-2222' }),
        table.updateClub('club-1', { phone: '555-3333' }),
      ];

      await Promise.all(updates);

      const result = await table.get('club-1');
      expect(result?.phone).toMatch(/^555-(1111|2222|3333)$/);
    });

    it('should handle empty string IDs', async () => {
      const club: ReplicatedClub = {
        id: '',
        name: 'Empty ID Club',
        email: 'empty@club.com',
        phone: '555-1234',
      };

      await table.set('', club);

      const result = await table.get('');
      expect(result).not.toBeNull();
      expect(result?.id).toBe('');
    });

    it('should handle special characters in string fields', async () => {
      const club: ReplicatedClub = {
        id: 'club-1',
        name: "O'Malley's Dog Club <script>",
        email: 'test+tag@club.com',
        phone: '(555) 123-4567',
        website: 'https://club.com?param=value&other=123',
        description: 'Description with "quotes" & ampersands',
      };

      await table.set('club-1', club);

      const result = await table.get('club-1');
      expect(result?.name).toBe("O'Malley's Dog Club <script>");
      expect(result?.email).toBe('test+tag@club.com');
      expect(result?.phone).toBe('(555) 123-4567');
      expect(result?.description).toBe('Description with "quotes" & ampersands');
    });

    it('should handle very long club names', async () => {
      const longName = 'A'.repeat(500);
      const club: ReplicatedClub = {
        id: 'club-1',
        name: longName,
        email: 'test@club.com',
        phone: '555-1234',
      };

      await table.set('club-1', club);

      const result = await table.get('club-1');
      expect(result?.name).toBe(longName);
      expect(result?.name.length).toBe(500);
    });

    it('should handle unicode characters in club data', async () => {
      const club: ReplicatedClub = {
        id: 'club-1',
        name: 'Köln Hundeclub 犬クラブ',
        email: 'test@köln-club.de',
        phone: '555-1234',
        city: 'München',
        description: 'Club with émojis 🐕 🏆',
      };

      await table.set('club-1', club);

      const result = await table.get('club-1');
      expect(result?.name).toBe('Köln Hundeclub 犬クラブ');
      expect(result?.email).toBe('test@köln-club.de');
      expect(result?.city).toBe('München');
      expect(result?.description).toBe('Club with émojis 🐕 🏆');
    });
  });

  describe('Complex Workflows', () => {
    it('should handle complete club lifecycle', async () => {
      const newClub = await table.createClub({
        name: 'New Club',
        email: 'new@club.com',
        phone: '555-1234',
        city: 'Seattle',
      });

      expect(newClub._syncStatus).toBe('pending');
      expect(newClub._localOnly).toBe(true);

      await table.updateClub(newClub.id, {
        website: 'https://newclub.com',
        description: 'Updated description',
      });

      let result = await table.get(newClub.id);
      expect(result?.website).toBe('https://newclub.com');
      expect(result?.description).toBe('Updated description');

      await table.updateClub(newClub.id, { phone: '555-9999' });

      result = await table.get(newClub.id);
      expect(result?.phone).toBe('555-9999');

      // Removal from this device after a server soft delete is the plain local
      // delete (features/delete purge); nothing queues a club DELETE.
      expect('deleteClubLocal' in table).toBe(false);
      await table.delete(newClub.id);

      result = await table.get(newClub.id);
      expect(result).toBeNull();
    });

    it('should handle batch club creation', async () => {
      const clubData = Array.from({ length: 10 }, (_, i) => ({
        name: `Club ${i + 1}`,
        email: `club${i + 1}@test.com`,
        phone: `555-000${i}`,
        city: i % 2 === 0 ? 'Seattle' : 'Portland',
      }));

      const createdClubs = await Promise.all(clubData.map(data => table.createClub(data)));

      expect(createdClubs).toHaveLength(10);

      const allClubs = await table.getAllClubs();
      expect(allClubs).toHaveLength(10);

      expect(allClubs.every(c => c._syncStatus === 'pending')).toBe(true);
    });

    it('should handle filtering clubs by multiple criteria', async () => {
      const clubs: ReplicatedClub[] = [
        {
          id: 'club-1',
          name: 'Seattle Club A',
          email: 'a@seattle.com',
          phone: '555-0001',
          city: 'Seattle',
          state: 'WA',
        },
        {
          id: 'club-2',
          name: 'Seattle Club B',
          email: 'b@seattle.com',
          phone: '555-0002',
          city: 'Seattle',
          state: 'WA',
        },
        {
          id: 'club-3',
          name: 'Portland Club A',
          email: 'a@portland.com',
          phone: '555-0003',
          city: 'Portland',
          state: 'OR',
        },
        {
          id: 'club-4',
          name: 'Portland Club B',
          email: 'b@portland.com',
          phone: '555-0004',
          city: 'Portland',
          state: 'OR',
        },
      ];

      for (const club of clubs) {
        await table.set(club.id, club);
      }

      const seattleClubs = await table.searchClubs('seattle');
      expect(seattleClubs).toHaveLength(2);

      const portlandClubs = await table.searchClubs('portland');
      expect(portlandClubs).toHaveLength(2);

      const clubAResults = await table.searchClubs('Club A');
      expect(clubAResults).toHaveLength(2);

      const allClubs = await table.getAllClubs();
      expect(allClubs).toHaveLength(4);
    });

    it('should handle sync with mixed new and updated clubs', async () => {
      const existingClub: ReplicatedClub = {
        id: 'club-1',
        name: 'Existing Club',
        email: 'existing@club.com',
        phone: '555-1234',
      };
      await table.set('club-1', existingClub);

      const remoteClubs = [
        {
          id: 'club-1',
          name: 'Updated Existing Club',
          email: 'updated@club.com',
          phone: '555-9999',
          updated_at: new Date(Date.now() + 1000).toISOString(),
          deleted_at: null,
        },
        {
          id: 'club-2',
          name: 'New Club',
          email: 'new@club.com',
          phone: '555-5555',
          updated_at: new Date().toISOString(),
          deleted_at: null,
        },
      ];

      const mockQueryChain = {
        data: remoteClubs,
        error: null,
      };

      const mockOrder = vi.fn().mockResolvedValue(mockQueryChain);
      const mockGt = vi.fn().mockReturnValue({ order: mockOrder });
      const mockIs = vi.fn().mockReturnValue({ gt: mockGt });
      const mockSelect = vi.fn().mockReturnValue({ is: mockIs });

      const { supabase } = await import('@/services/database/supabaseClient');
      vi.mocked(supabase.from).mockReturnValue(
        fromAny({
          select: mockSelect,
        })
      );

      const result = await table.sync();

      expect(result.success).toBe(true);
      expect(result.rowsAffected).toBe(2);
      expect(result.conflictsResolved).toBe(1);

      const updatedClub = await table.get('club-1');
      expect(updatedClub?.name).toBe('Updated Existing Club');
      expect(updatedClub?.email).toBe('updated@club.com');

      const newClub = await table.get('club-2');
      expect(newClub?.name).toBe('New Club');
      expect(newClub?.email).toBe('new@club.com');
    });
  });

  // MYK9-572 P2-A: the incremental sync above only ever ADDS/UPDATES rows
  // still visible under clubs_select — it has no tombstone signal for a row
  // that fell OUT of visibility (authorization revoked, membership lapsed).
  // reconcileVisibility() closes that gap by pruning against the complete
  // live/visible id set, the same pattern ReplicatedDogsTable.
  // reconcileDeleted() already uses.
  describe('reconcileVisibility (MYK9-572)', () => {
    // Round 4 (P3-3): reconcileVisibility now makes TWO calls — a
    // `count: 'exact', head: true` probe for the true total (PostgREST's
    // own max_rows=1000 caps the row-fetch response regardless of
    // `.limit()`, so the row count alone can never prove truncation), then
    // the actual id fetch. Build a two-call `from()` mock accordingly.
    function mockCountAndFetch(count: number, rows: { id: string }[] | null, fetchError?: unknown) {
      const countIs = vi.fn().mockResolvedValue({ count, error: null });
      const countSelect = vi.fn().mockReturnValue({ is: countIs });

      const { chain, answer: mockLimit } = pagedChain(rows, fetchError ?? null);
      const dataSelect = vi.fn().mockReturnValue(chain);

      return { countSelect, countIs, dataSelect, mockLimit };
    }

    it('removes a locally-cached club that is absent from the live id list', async () => {
      await table.set('club-visible', {
        id: 'club-visible',
        name: 'Still Visible Club',
        email: 'visible@club.com',
        phone: '555-1111',
      });
      await table.set('club-revoked', {
        id: 'club-revoked',
        name: 'Revoked Club',
        email: 'revoked@club.com',
        phone: '555-2222',
      });

      const { countSelect, dataSelect } = mockCountAndFetch(1, [{ id: 'club-visible' }]);

      const { supabase } = await import('@/services/database/supabaseClient');
      vi.mocked(supabase.from)
        .mockReturnValueOnce(fromAny({ select: countSelect }))
        // Every later read is an id page: the data page, then the empty one.
        .mockReturnValue(fromAny({ select: dataSelect }));

      const removed = await table.reconcileVisibility();

      expect(removed).toBe(1);
      expect(await table.get('club-visible')).not.toBeNull();
      expect(await table.get('club-revoked')).toBeNull();
      // Count-column LESSON: name the column, never '*', on an
      // allowlisted table (docs/lessons/README.md#postgrest-count-column).
      expect(countSelect).toHaveBeenCalledWith('id', { count: 'exact', head: true });
    });

    it('removes nothing when the count probe fails (never prune against a partial set)', async () => {
      await table.set('club-a', { id: 'club-a', name: 'Club A', email: 'a@club.com', phone: '1' });

      const countIs = vi
        .fn()
        .mockResolvedValue({ count: null, error: { message: 'network error' } });
      const countSelect = vi.fn().mockReturnValue({ is: countIs });

      const { supabase } = await import('@/services/database/supabaseClient');
      vi.mocked(supabase.from).mockReturnValue(fromAny({ select: countSelect }));

      const removed = await table.reconcileVisibility();

      expect(removed).toBe(0);
      expect(await table.get('club-a')).not.toBeNull();
    });

    it('removes nothing when the id fetch fails (never prune against a partial set)', async () => {
      await table.set('club-a', { id: 'club-a', name: 'Club A', email: 'a@club.com', phone: '1' });

      const { countSelect, dataSelect } = mockCountAndFetch(1, null, { message: 'network error' });

      const { supabase } = await import('@/services/database/supabaseClient');
      vi.mocked(supabase.from)
        .mockReturnValueOnce(fromAny({ select: countSelect }))
        // Every later read is an id page: the data page, then the empty one.
        .mockReturnValue(fromAny({ select: dataSelect }));

      const removed = await table.reconcileVisibility();

      expect(removed).toBe(0);
      expect(await table.get('club-a')).not.toBeNull();
    });

    // P2-2 / P3-3: a set smaller than the exact-count probe is partial, and pruning
    // against it would wipe every still-visible club that was not read. MYK9-2252: the
    // ids are paged, so a set past 1,000 is read whole; only a set that falls short of
    // the count (here 1 id read of 1001) refuses to prune.
    it('removes nothing when the ids read fall short of the true count (truncation guard)', async () => {
      await table.set('club-a', { id: 'club-a', name: 'Club A', email: 'a@club.com', phone: '1' });

      const { countSelect, dataSelect } = mockCountAndFetch(1001, [{ id: 'club-a' }]);

      const { supabase } = await import('@/services/database/supabaseClient');
      vi.mocked(supabase.from)
        .mockReturnValueOnce(fromAny({ select: countSelect }))
        // Every later read is an id page: the data page, then the empty one.
        .mockReturnValue(fromAny({ select: dataSelect }));

      const removed = await table.reconcileVisibility();

      expect(removed).toBe(0);
      expect(await table.get('club-a')).not.toBeNull();
    });

    it('reads the ids in pages of 1000', async () => {
      await table.set('club-a', { id: 'club-a', name: 'Club A', email: 'a@club.com', phone: '1' });

      const { countSelect, dataSelect, mockLimit } = mockCountAndFetch(1, [{ id: 'club-a' }]);

      const { supabase } = await import('@/services/database/supabaseClient');
      vi.mocked(supabase.from)
        .mockReturnValueOnce(fromAny({ select: countSelect }))
        // Every later read is an id page: the data page, then the empty one.
        .mockReturnValue(fromAny({ select: dataSelect }));

      await table.reconcileVisibility();

      expect(mockLimit).toHaveBeenCalledWith(1000);
    });
  });

  describe('Singleton Export', () => {
    it('should export singleton instance', async () => {
      const { replicatedClubsTable } = await import('../ReplicatedClubsTable');

      expect(replicatedClubsTable).toBeInstanceOf(ReplicatedClubsTable);
      expect(replicatedClubsTable.getTableName()).toBe('clubs');
    });
  });
});
