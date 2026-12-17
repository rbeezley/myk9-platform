import { createDatabaseError } from '@/services/database/databaseError';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { ReplicatedDog } from '@/services/replication/ReplicatedDogsTable';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';

// ---------------------------------------------------------------------------
// Mock the replication singletons using vi.hoisted so the variables are
// available when vi.mock factories execute (vi.mock is hoisted above const).
// ---------------------------------------------------------------------------

const { mockDogsTable, mockEntriesTable, mockDogRegistrationsTable, mockServerRegistrationRows } =
  vi.hoisted(() => ({
    mockDogsTable: {
      getAllDogs: vi.fn(),
      getAllDogsWithStatus: vi.fn(),
      getDogById: vi.fn(),
      getDogsByOwner: vi.fn(),
      searchDogs: vi.fn(),
      getAll: vi.fn(),
      get getAllOrThrow() {
        return this.getAll;
      },
    },
    mockEntriesTable: {
      getAll: vi.fn(),
      get getAllOrThrow() {
        return this.getAll;
      },
    },
    mockDogRegistrationsTable: {
      getRegistrationsForDogs: vi.fn(),
      getUnsentWorkForDogs: vi.fn(),
      getRegistrationsForDog: vi.fn(),
    },
    mockServerRegistrationRows: vi.fn(() => [] as Record<string, unknown>[]),
  }));

vi.mock('@/services/replication/ReplicatedDogsTable', () => ({
  replicatedDogsTable: mockDogsTable,
}));

vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: mockEntriesTable,
}));

vi.mock('@/services/replication/ReplicatedDogRegistrationsTable', () => ({
  replicatedDogRegistrationsTable: mockDogRegistrationsTable,
}));

// Mock supabase client. The roster reads and the dog page read the server first
// (MYK9-1139, MYK9-1126), so this file pins the DEVICE copy, which answers only
// when the server cannot be reached: every `dogs` query rejects as a network
// failure, and the tests run with `navigator.onLine` false. `in` is the batch
// read of registrations and owners.
vi.mock('@/services/database/supabaseClient', () => {
  const unreachable = () => ({ data: null, error: { message: 'Failed to fetch' } });
  return {
    supabase: {
      from: () => ({
        select: () => {
          const chain: Record<string, unknown> = {};
          for (const method of ['eq', 'or', 'is', 'order', 'ilike']) chain[method] = () => chain;
          chain.in = () => Promise.resolve({ data: mockServerRegistrationRows(), error: null });
          chain.single = () => Promise.resolve(unreachable());
          chain.then = (
            resolve: (value: unknown) => unknown,
            reject: (reason: unknown) => unknown
          ) => Promise.resolve(unreachable()).then(resolve, reject);
          return chain;
        },
      }),
    },
    logQuery: vi.fn(),
    createDatabaseError,
  };
});

// Now import the functions under test
import {
  getAllDogs,
  getDogById,
  getDogsByOwner,
  searchDogs,
  getDogStatistics,
} from '@/services/database/dogs';

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

function makeDog(overrides: Partial<ReplicatedDog> = {}): ReplicatedDog {
  return {
    id: 'dog-1',
    name: 'Bella',
    callName: 'Bell',
    breed: 'Golden Retriever',
    sex: 'female',
    dateOfBirth: '2022-03-15',
    ownerId: 'person-1',
    height: '24',
    weight: '65',
    color: 'Golden',
    microchipNumber: '123456789',
    isSpayedNeutered: true,
    imageUrl: 'https://example.com/bella.jpg',
    ...overrides,
  };
}

function makeEntry(overrides: Partial<ReplicatedEntry> = {}): ReplicatedEntry {
  return {
    id: 'entry-1',
    classId: 'class-1',
    showId: 'show-1',
    dogId: 'dog-1',
    handlerId: 'person-1',
    armband: '101',
    handler: 'Jane Doe',
    entryStatus: 'confirmed',
    jumpHeight: '20',
    entryFee: 30,
    paymentStatus: 'paid',
    runOrder: 1,
    moveUpRequested: false,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('dogQueries (replication)', () => {
  let onLine: { mockRestore: () => void } | undefined;
  afterEach(() => {
    onLine?.mockRestore();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    // getAllDogs() in reads.ts reads through getAllDogsWithStatus so a cold
    // local store cannot masquerade as an empty roster; these tests exercise a
    // warm store, so the wrapper just reports what getAllDogs returns.
    mockDogsTable.getAllDogsWithStatus.mockImplementation(async () => ({
      rows: await mockDogsTable.getAllDogs(),
      cold: false,
    }));
    mockServerRegistrationRows.mockReturnValue([]);
    mockDogRegistrationsTable.getUnsentWorkForDogs.mockResolvedValue([]);
    mockDogRegistrationsTable.getRegistrationsForDogs.mockResolvedValue([]);
    mockDogRegistrationsTable.getRegistrationsForDog.mockResolvedValue([]);
  });

  // -----------------------------------------------------------------------
  // getAllDogs
  // -----------------------------------------------------------------------
  describe('getAllDogs', () => {
    it('returns dogs filtered by ownerId and sorted by name', async () => {
      const dogs = [
        makeDog({ id: 'dog-2', name: 'Zeus', ownerId: 'person-1' }),
        makeDog({ id: 'dog-1', name: 'Bella', ownerId: 'person-1' }),
        makeDog({ id: 'dog-3', name: 'Max', ownerId: 'person-2' }),
      ];
      mockDogsTable.getAllDogs.mockResolvedValue(dogs);

      const result = await getAllDogs('person-1');

      expect(result.error).toBeNull();
      expect(result.data).toHaveLength(2);
      // Sorted by name ascending
      expect((result.data[0] as Record<string, unknown>).name).toBe('Bella');
      expect((result.data[1] as Record<string, unknown>).name).toBe('Zeus');
    });

    it('returns correct snake_case shape', async () => {
      mockDogsTable.getAllDogs.mockResolvedValue([makeDog()]);

      const result = await getAllDogs('person-1');

      expect(result.data).toHaveLength(1);
      const row = result.data[0] as Record<string, unknown>;
      expect(row.id).toBe('dog-1');
      expect(row.name).toBe('Bella');
      expect(row.call_name).toBe('Bell');
      expect(row.breed).toBe('Golden Retriever');
      expect(row.sex).toBe('female');
      expect(row.date_of_birth).toBe('2022-03-15');
      expect(row.owner_id).toBe('person-1');
      expect(row.height).toBe('24');
      expect(row.weight).toBe('65');
      expect(row.color).toBe('Golden');
      expect(row.microchip_number).toBe('123456789');
      expect(row.spayed_neutered).toBe(true);
      expect(row.image_url).toBe('https://example.com/bella.jpg');
      expect(row.deleted_at).toBeNull();
    });

    it('includes local pending registrations when PostgREST has not synced them yet', async () => {
      // Registrations reach the server here (a reachable registrations read beside an unreachable
      // dogs read); with the browser offline both go to the device, which other tests pin.
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
      mockDogsTable.getAllDogs.mockResolvedValue([makeDog()]);
      mockDogRegistrationsTable.getUnsentWorkForDogs.mockResolvedValue([
        {
          id: 'registration-local-1',
          dogId: 'dog-1',
          organization: 'AKC',
          registrationNumber: 'SW123456',
          registeredName: 'Beacon Hill Fast Lane',
          breed: 'Golden Retriever',
          status: 'pending',
          _localOnly: true,
          _queuedAdd: true,
        },
      ]);

      const result = await getAllDogs('person-1');

      const row = result.data[0] as Record<string, unknown>;
      expect(row.registrations).toEqual([
        expect.objectContaining({
          id: 'registration-local-1',
          dog_id: 'dog-1',
          registration_number: 'SW123456',
        }),
      ]);
    });

    it('dedupes stale local registration rows after the server registration syncs with a different id', async () => {
      // Registrations reach the server here (a reachable registrations read beside an unreachable
      // dogs read); with the browser offline both go to the device, which other tests pin.
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
      mockDogsTable.getAllDogs.mockResolvedValue([makeDog()]);
      mockServerRegistrationRows.mockReturnValue([
        {
          id: 'registration-server-1',
          dog_id: 'dog-1',
          organization: 'AKC',
          registration_number: 'SW123456',
          registered_name: 'Beacon Hill Fast Lane',
          breed: 'Golden Retriever',
          status: 'approved',
        },
      ]);
      mockDogRegistrationsTable.getUnsentWorkForDogs.mockResolvedValue([
        {
          id: 'registration-local-1',
          dogId: 'dog-1',
          organization: 'akc',
          registrationNumber: 'SW-123-456',
          registeredName: 'Beacon Hill Fast Lane',
          breed: 'Golden Retriever',
          status: 'pending',
          _localOnly: true,
          _queuedAdd: true,
        },
      ]);

      const result = await getAllDogs('person-1');

      const row = result.data[0] as Record<string, unknown>;
      expect(row.registrations).toEqual([
        expect.objectContaining({
          id: 'registration-server-1',
          dog_id: 'dog-1',
          registration_number: 'SW123456',
          status: 'approved',
        }),
      ]);
    });

    it('returns empty array when no dogs match ownership', async () => {
      mockDogsTable.getAllDogs.mockResolvedValue([makeDog({ ownerId: 'other-person' })]);

      const result = await getAllDogs('person-1');

      expect(result.error).toBeNull();
      expect(result.data).toEqual([]);
    });

    it('returns empty array when no dogs exist', async () => {
      mockDogsTable.getAllDogs.mockResolvedValue([]);

      const result = await getAllDogs('person-1');

      expect(result.error).toBeNull();
      expect(result.data).toEqual([]);
    });

    it('orders replicated showAll dogs by name ascending without mutating the source rows', async () => {
      const dogs = [
        makeDog({ id: 'dog-z', name: 'Zeus', ownerId: 'person-1' }),
        makeDog({ id: 'dog-a', name: 'Ada', ownerId: 'person-2' }),
        makeDog({ id: 'dog-m', name: 'Mabel', ownerId: 'person-3' }),
      ];
      mockDogsTable.getAllDogs.mockResolvedValue(dogs);

      const result = await getAllDogs('secretary-person', true);

      expect(result.data.map(row => (row as Record<string, unknown>).name)).toEqual([
        'Ada',
        'Mabel',
        'Zeus',
      ]);
      expect(dogs.map(dog => dog.id)).toEqual(['dog-z', 'dog-a', 'dog-m']);
    });
  });

  // -----------------------------------------------------------------------
  // getDogById
  // -----------------------------------------------------------------------
  // getDogById reads the server first (MYK9-1126; its online paths are in
  // services/database/dogs/__tests__/dogDetailRead.test.ts). These cover the
  // device copy, which answers only when the server cannot be reached.
  describe('getDogById, server unreachable', () => {
    it('returns the device dog without entries (the dog page reads those itself)', async () => {
      mockDogsTable.getDogById.mockResolvedValue(makeDog());
      mockEntriesTable.getAll.mockResolvedValue([makeEntry({ dogId: 'dog-1' })]);

      const result = await getDogById('dog-1');

      expect(result.error).toBeNull();
      const row = result.data as Record<string, unknown>;
      expect(row.id).toBe('dog-1');
      expect(row.name).toBe('Bella');
      // MYK9-1126: entries come from getEntriesByDog, never from this row.
      expect(row.entries).toBeUndefined();
      expect(mockEntriesTable.getAll).not.toHaveBeenCalled();
    });

    it('includes local pending registrations in dog detail reads', async () => {
      // Registrations reach the server here (a reachable registrations read beside an unreachable
      // dogs read); with the browser offline both go to the device, which other tests pin.
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
      mockDogsTable.getDogById.mockResolvedValue(makeDog());
      mockEntriesTable.getAll.mockResolvedValue([]);
      mockDogRegistrationsTable.getUnsentWorkForDogs.mockResolvedValue([
        {
          id: 'registration-local-1',
          dogId: 'dog-1',
          organization: 'AKC',
          registrationNumber: 'SW123456',
          registeredName: 'Beacon Hill Fast Lane',
          breed: 'Golden Retriever',
          status: 'pending',
          _localOnly: true,
          _queuedAdd: true,
        },
      ]);

      const result = await getDogById('dog-1');

      const row = result.data as Record<string, unknown>;
      expect(row.registrations).toEqual([
        expect.objectContaining({
          id: 'registration-local-1',
          dog_id: 'dog-1',
          registration_number: 'SW123456',
        }),
      ]);
    });

    it('returns an error, not a missing dog, when the dog is not on this device', async () => {
      mockDogsTable.getDogById.mockResolvedValue(null);

      const result = await getDogById('non-existent');

      expect(result.data).toBeNull();
      expect(result.error).not.toBeNull();
    });
  });

  // -----------------------------------------------------------------------
  // getDogsByOwner
  // -----------------------------------------------------------------------
  describe('getDogsByOwner', () => {
    it('returns dogs sorted by name ascending', async () => {
      const dogs = [
        makeDog({ id: 'dog-2', name: 'Zeus' }),
        makeDog({ id: 'dog-1', name: 'Bella' }),
      ];
      mockDogsTable.getDogsByOwner.mockResolvedValue(dogs);

      const result = await getDogsByOwner('person-1');

      expect(result.error).toBeNull();
      expect(result.data).toHaveLength(2);
      expect((result.data[0] as Record<string, unknown>).name).toBe('Bella');
      expect((result.data[1] as Record<string, unknown>).name).toBe('Zeus');
    });

    it('returns snake_case shape without joins', async () => {
      mockDogsTable.getDogsByOwner.mockResolvedValue([makeDog()]);

      const result = await getDogsByOwner('person-1');

      const row = result.data[0] as Record<string, unknown>;
      expect(row.id).toBe('dog-1');
      expect(row.owner_id).toBe('person-1');
      expect(row.call_name).toBe('Bell');
      // registrations default to empty array
      expect(row.registrations).toEqual([]);
    });

    it('returns empty array when owner has no dogs', async () => {
      mockDogsTable.getDogsByOwner.mockResolvedValue([]);

      const result = await getDogsByOwner('person-1');

      expect(result.error).toBeNull();
      expect(result.data).toEqual([]);
    });
  });

  // -----------------------------------------------------------------------
  // searchDogs
  // -----------------------------------------------------------------------
  describe('searchDogs', () => {
    it('filters results by ownership and sorts by name', async () => {
      const dogs = [
        makeDog({ id: 'dog-2', name: 'Zeus', ownerId: 'person-1' }),
        makeDog({ id: 'dog-1', name: 'Bella', ownerId: 'person-1' }),
        makeDog({ id: 'dog-3', name: 'Bella Jr', ownerId: 'person-2' }),
      ];
      mockDogsTable.searchDogs.mockResolvedValue(dogs);

      const result = await searchDogs('bell', 'person-1');

      expect(result.error).toBeNull();
      // Only person-1's dogs
      expect(result.data).toHaveLength(2);
      // Sorted by name ascending
      expect((result.data[0] as Record<string, unknown>).name).toBe('Bella');
      expect((result.data[1] as Record<string, unknown>).name).toBe('Zeus');
    });

    it('returns empty array when no matches', async () => {
      mockDogsTable.searchDogs.mockResolvedValue([]);

      const result = await searchDogs('zzz', 'person-1');

      expect(result.data).toEqual([]);
      expect(result.error).toBeNull();
    });

    it('passes search term to replicated table', async () => {
      mockDogsTable.searchDogs.mockResolvedValue([]);

      await searchDogs('golden', 'person-1');

      expect(mockDogsTable.searchDogs).toHaveBeenCalledWith('golden');
    });
  });

  // -----------------------------------------------------------------------
  // getDogStatistics
  // -----------------------------------------------------------------------
  describe('getDogStatistics', () => {
    it('returns total count of dogs matching ownership', async () => {
      const dogs = [
        makeDog({ id: 'dog-1', ownerId: 'person-1' }),
        makeDog({ id: 'dog-2', ownerId: 'person-1' }),
        makeDog({ id: 'dog-3', ownerId: 'person-2' }),
      ];
      mockDogsTable.getAllDogs.mockResolvedValue(dogs);

      const result = await getDogStatistics('person-1');

      expect(result.error).toBeNull();
      expect(result.data).toEqual({ total: 2 });
    });

    it('returns 0 when no dogs match', async () => {
      mockDogsTable.getAllDogs.mockResolvedValue([]);

      const result = await getDogStatistics('person-1');

      expect(result.data).toEqual({ total: 0 });
      expect(result.error).toBeNull();
    });
  });
});
