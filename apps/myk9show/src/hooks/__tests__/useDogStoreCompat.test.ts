import { createDatabaseError } from '@/services/database/databaseError';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import type { DogInput } from '@/store/dogStore';
import { getDogBreedLabel, BREED_NOT_SET, type Dog } from '@/types/dog-types';
import { queryKeys } from '@/lib/queryClient';
import { cachedRegistrationRowsForDog } from '../dogRegistrationHydration';

// ── Mocks (hoisted so factories can reference them) ──────────────────────────

const {
  mockSetReplicatedDog,
  mockCreateReplicatedDogWithId,
  mockCreateReplicatedDogWithRegistrationsRpc,
  mockDeleteReplicatedDog,
  mockGetAllReplicatedDogs,
  mockGetPendingDogMutationIdsForRow,
  mockCreateMutateAsync,
  mockDeleteMutateAsync,
  mockCreateReplicatedDogRegistrationsForDog,
  mockCreateLocalReplicatedDogRegistrationsForDog,
  mockGetRegistrationsForDogs,
  mockUpdateReplicatedDog,
  mockServerRegistrationsIn,
  mockDogsQueryData,
  mockGetReplicatedDogById,
} = vi.hoisted(() => ({
  mockSetReplicatedDog: vi.fn(),
  mockCreateReplicatedDogWithId: vi.fn(),
  mockCreateReplicatedDogWithRegistrationsRpc: vi.fn(),
  mockDeleteReplicatedDog: vi.fn(),
  mockGetAllReplicatedDogs: vi.fn(),
  mockGetPendingDogMutationIdsForRow: vi.fn(),
  mockCreateMutateAsync: vi.fn(),
  mockDeleteMutateAsync: vi.fn(),
  mockCreateReplicatedDogRegistrationsForDog: vi.fn(),
  mockCreateLocalReplicatedDogRegistrationsForDog: vi.fn(),
  mockGetRegistrationsForDogs: vi.fn(),
  mockUpdateReplicatedDog: vi.fn(),
  mockServerRegistrationsIn: vi.fn(),
  mockDogsQueryData: vi.fn(() => [] as unknown[]),
  mockGetReplicatedDogById: vi.fn(),
}));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { from: () => ({ select: () => ({ in: mockServerRegistrationsIn }) }) },
  logQuery: vi.fn(),
  createDatabaseError,
}));

vi.mock('@/services/replication/ReplicatedDogsTable', () => ({
  replicatedDogsTable: {
    getAllDogs: mockGetAllReplicatedDogs,
    set: mockSetReplicatedDog,
    updateDog: mockUpdateReplicatedDog,
    createDogWithId: mockCreateReplicatedDogWithId,
    createDogWithRegistrationsRpc: mockCreateReplicatedDogWithRegistrationsRpc,
    getPendingMutationIdsForRow: mockGetPendingDogMutationIdsForRow,
    delete: mockDeleteReplicatedDog,
    get: vi.fn().mockResolvedValue(null),
    getDogById: mockGetReplicatedDogById,
    getAll: mockGetAllReplicatedDogs,
    getAllOrThrow: mockGetAllReplicatedDogs,
  },
}));

vi.mock('@/services/replication/ReplicatedDogRegistrationsTable', () => ({
  createRegistrationTimestamps: (count: number) =>
    Array.from({ length: count }, (_, index) => `2024-01-01T00:00:0${index}.000Z`),
  replicatedDogRegistrationsTable: {
    createRegistrationsForDog: mockCreateReplicatedDogRegistrationsForDog,
    createLocalRegistrationsForDog: mockCreateLocalReplicatedDogRegistrationsForDog,
    toSupabaseRow: (registration: Record<string, unknown>) => registration,
    getRegistrationsForDogs: mockGetRegistrationsForDogs,
    getUnsentWorkForDogs: vi.fn(async () => []),
  },
}));

const mockUseDogsQuery = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/queries/useDogsDatabase', () => ({
  useDogsQuery: (options?: { enabled?: boolean }) => {
    mockUseDogsQuery(options);
    return {
      data: mockDogsQueryData(),
      isLoading: false,
      error: null,
      isStale: false,
      isFetching: false,
      refetch: vi.fn(),
    };
  },
  useCreateDogMutation: () => ({
    mutateAsync: mockCreateMutateAsync,
    isPending: false,
    error: null,
  }),
  useDeleteDogMutation: () => ({
    mutateAsync: mockDeleteMutateAsync,
    isPending: false,
    error: null,
  }),
  useDogStatisticsQuery: () => ({ data: undefined, isLoading: false }),
  useDogQuery: () => ({ data: null, isLoading: false, error: null }),
  useDogsByOwnerQuery: () => ({ data: [], isLoading: false, error: null }),
}));

vi.mock('@/hooks/dogStoreCompatHelpers', () => ({
  syncDogRegistrations: vi.fn().mockResolvedValue(false),
}));

// Import the hook AFTER mocks are set up
import { useDogStoreCompat } from '../useDogStoreCompat';

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeWrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: queryClient }, children);
}

const baseDogInput: DogInput = {
  name: 'Biscuit',
  breed: 'Beagle',
  sex: 'male',
  ownerId: 'person-123',
};

const mockDbDog = {
  id: 'server-uuid',
  name: 'Biscuit',
  breed: 'Beagle',
  sex: 'male',
  owner_id: 'person-123',
  call_name: null,
  date_of_birth: null,
  color: null,
  height: null,
  weight: null,
  microchip_number: null,
  spayed_neutered: null,
  image_url: null,
  owner: null,
  registrations: [],
};

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('useDogStoreCompat.addDog — local-first', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateMutateAsync.mockResolvedValue(mockDbDog);
    mockCreateReplicatedDogRegistrationsForDog.mockResolvedValue([]);
    mockCreateLocalReplicatedDogRegistrationsForDog.mockResolvedValue([]);
    mockGetPendingDogMutationIdsForRow.mockResolvedValue(['dog-mutation-1']);
    mockCreateReplicatedDogWithId.mockImplementation(dog =>
      Promise.resolve({
        ...dog,
        _syncStatus: 'pending',
        _localOnly: true,
      })
    );
    mockCreateReplicatedDogWithRegistrationsRpc.mockImplementation(dog =>
      Promise.resolve({
        ...dog,
        _syncStatus: 'pending',
        _localOnly: true,
      })
    );
    mockSetReplicatedDog.mockResolvedValue(undefined);
    mockDeleteReplicatedDog.mockResolvedValue(undefined);
    mockGetAllReplicatedDogs.mockResolvedValue([]);
    mockServerRegistrationsIn.mockResolvedValue({ data: [], error: null });
    mockGetRegistrationsForDogs.mockResolvedValue([]);
  });

  it('treats cached dog data as ready when the query is not successful', () => {
    const { result } = renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });

    // The query mock supplies cached data without isSuccess, as a failed
    // background refetch can do in the real query state.
    expect(result.current.isReady).toBe(true);
  });

  it('writes to IndexedDB before PostgREST insert', async () => {
    let indexedDbWriteOrder = 0;
    let postgrestCallOrder = 0;
    let counter = 0;

    mockSetReplicatedDog.mockImplementation(() => {
      indexedDbWriteOrder = ++counter;
      return Promise.resolve();
    });
    mockCreateMutateAsync.mockImplementation(() => {
      postgrestCallOrder = ++counter;
      return Promise.resolve(mockDbDog);
    });

    const { result } = renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });

    await act(async () => {
      await result.current.addDog(baseDogInput);
    });

    expect(indexedDbWriteOrder).toBeGreaterThan(0);
    expect(postgrestCallOrder).toBeGreaterThan(0);
    expect(indexedDbWriteOrder).toBeLessThan(postgrestCallOrder);
  });

  // MYK9-90 §5.1 — `dogs.call_name` is NOT NULL, and the mappers are what
  // reject a dog that cannot satisfy it. They now run BEFORE the local write:
  // called after it, the throw fired from outside `addDog`'s rollback `try`,
  // so creation reported an error while leaving the row behind in IndexedDB.
  // "   " is the specific input — it is truthy, so it survived every `||`.
  it.each([
    ['whitespace-only', '   '],
    ['empty', ''],
  ])('leaves no ghost dog in IndexedDB when the call name is %s', async (_label, callName) => {
    const { result } = renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });

    await act(async () => {
      await expect(
        result.current.addDog({ ...baseDogInput, name: callName, callName })
      ).rejects.toThrow(/call name/i);
    });

    // The invariant: nothing was persisted locally, so nothing needs rolling back.
    expect(mockSetReplicatedDog).not.toHaveBeenCalled();
    expect(mockDeleteReplicatedDog).not.toHaveBeenCalled();
    expect(mockCreateMutateAsync).not.toHaveBeenCalled();
  });

  it('writes to IndexedDB with isDirty=false (synced status)', async () => {
    const { result } = renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });

    await act(async () => {
      await result.current.addDog(baseDogInput);
    });

    expect(mockSetReplicatedDog).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ name: 'Biscuit', breed: 'Beagle' }),
      false
    );
  });

  it('uses the same UUID for IndexedDB and PostgREST', async () => {
    const { result } = renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });

    await act(async () => {
      await result.current.addDog(baseDogInput);
    });

    const indexedDbId = mockSetReplicatedDog.mock.calls[0][0] as string;
    const postgrestPayload = mockCreateMutateAsync.mock.calls[0][0] as Record<string, unknown>;
    expect(postgrestPayload.id).toBe(indexedDbId);
  });

  it('removes from IndexedDB when PostgREST insert fails', async () => {
    mockCreateMutateAsync.mockRejectedValue(new Error('Network error'));

    const { result } = renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });

    await act(async () => {
      await expect(result.current.addDog(baseDogInput)).rejects.toThrow();
    });

    expect(mockDeleteReplicatedDog).toHaveBeenCalledWith(expect.any(String));
  });

  it('uses same UUID in rollback delete as in initial IndexedDB write', async () => {
    mockCreateMutateAsync.mockRejectedValue(new Error('fail'));

    const { result } = renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });

    await act(async () => {
      await expect(result.current.addDog(baseDogInput)).rejects.toThrow();
    });

    const writtenId = mockSetReplicatedDog.mock.calls[0][0] as string;
    const deletedId = mockDeleteReplicatedDog.mock.calls[0][0] as string;
    expect(deletedId).toBe(writtenId);
  });

  // This test pins the invariant that `addDog` writes the new dog into the
  // same IndexedDB store that `getAllDogs` reads from. A Map-backed mock
  // stands in for replicatedDogsTable. We do not exercise the
  // `useDogsQuery → dogQueries.getAllDogs → withReplicationFallback` path
  // here (that is mocked at the `useDogsQuery` level); the Supabase-merge
  // behavior is covered in `dogQueries.test.ts`.
  it('REGRESSION: after addDog, IndexedDB store holds both pre-existing and new dog', async () => {
    const existingDog = {
      id: 'existing-uuid',
      name: 'Rex',
      breed: 'Lab',
      sex: 'male',
      ownerId: 'person-123',
    };
    const store = new Map<string, unknown>([[existingDog.id, existingDog]]);
    mockSetReplicatedDog.mockImplementation((id: string, dog: unknown) => {
      store.set(id, dog);
      return Promise.resolve();
    });
    mockDeleteReplicatedDog.mockImplementation((id: string) => {
      store.delete(id);
      return Promise.resolve();
    });
    mockGetAllReplicatedDogs.mockImplementation(() => Promise.resolve(Array.from(store.values())));

    const { result } = renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });

    await act(async () => {
      await result.current.addDog({ ...baseDogInput, name: 'Biscuit' });
    });

    const all = (await mockGetAllReplicatedDogs()) as Array<{ name: string }>;
    expect(all).toHaveLength(2);
    expect(all.map(d => d.name).sort()).toEqual(['Biscuit', 'Rex']);
  });

  it('REGRESSION: rollback removes new dog from IndexedDB store, leaving pre-existing dogs', async () => {
    const existingDog = {
      id: 'existing-uuid',
      name: 'Rex',
      breed: 'Lab',
      sex: 'male',
      ownerId: 'person-123',
    };
    const store = new Map<string, unknown>([[existingDog.id, existingDog]]);
    mockSetReplicatedDog.mockImplementation((id: string, dog: unknown) => {
      store.set(id, dog);
      return Promise.resolve();
    });
    mockDeleteReplicatedDog.mockImplementation((id: string) => {
      store.delete(id);
      return Promise.resolve();
    });
    mockGetAllReplicatedDogs.mockImplementation(() => Promise.resolve(Array.from(store.values())));
    mockCreateMutateAsync.mockRejectedValue(new Error('Network error'));

    const { result } = renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });

    await act(async () => {
      await expect(result.current.addDog({ ...baseDogInput, name: 'Biscuit' })).rejects.toThrow();
    });

    const all = (await mockGetAllReplicatedDogs()) as Array<{ name: string }>;
    expect(all).toHaveLength(1);
    expect(all[0]!.name).toBe('Rex');
  });

  it('does not mask PostgREST error when IndexedDB rollback itself fails', async () => {
    mockCreateMutateAsync.mockRejectedValue(new Error('PostgREST down'));
    mockDeleteReplicatedDog.mockRejectedValue(new Error('IndexedDB blown up'));

    const { result } = renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });

    await act(async () => {
      await expect(result.current.addDog(baseDogInput)).rejects.toThrow('PostgREST down');
    });

    expect(mockDeleteReplicatedDog).toHaveBeenCalled();
  });

  it('creates a dog through the offline-first atomic registration RPC path', async () => {
    const registrations = [
      {
        organization: 'AKC',
        number: 'SW123456',
        registeredName: 'Beacon Hill Fast Lane',
        type: 'Border Collie',
        status: 'pending',
      },
    ];
    mockCreateLocalReplicatedDogRegistrationsForDog.mockResolvedValue([
      {
        id: 'registration-1',
        dogId: 'dog-1',
        organization: 'AKC',
        registrationNumber: 'SW123456',
        registeredName: 'Beacon Hill Fast Lane',
        breed: 'Border Collie',
        status: 'pending',
        createdAt: '2024-01-01T00:00:00.000Z',
      },
    ]);
    const { result } = renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });

    await act(async () => {
      await result.current.addDogOfflineFirst(
        { ...baseDogInput, registrations },
        { dependsOn: ['person-mutation-1'] }
      );
    });

    const [replicatedDog, registrationRows, options] =
      mockCreateReplicatedDogWithRegistrationsRpc.mock.calls[0];
    expect(replicatedDog).toEqual(
      expect.objectContaining({
        id: expect.any(String),
        name: 'Biscuit',
        breed: 'Beagle',
        ownerId: 'person-123',
      })
    );
    // MYK9-90 round 4: the RPC payload must carry the ordered creation
    // timestamp the local mirror also gets. Without it every registration in the
    // RPC's transaction gets an identical server `created_at` and the primary
    // registration is decided by a random server UUID.
    expect(registrationRows).toEqual([
      {
        organization: 'AKC',
        registered_name: 'Beacon Hill Fast Lane',
        registration_date: null,
        registration_number: 'SW123456',
        breed: 'Border Collie',
        status: 'pending',
        created_at: '2024-01-01T00:00:00.000Z',
      },
    ]);
    expect(options).toEqual({ dependsOn: ['person-mutation-1'] });
    // The placeholders carry the same ordered timestamps as the RPC payload.
    expect(mockCreateLocalReplicatedDogRegistrationsForDog).toHaveBeenCalledWith(
      replicatedDog.id,
      registrations,
      ['2024-01-01T00:00:00.000Z']
    );
    // MYK9-1090: the dog is written dirty and queued BEFORE its placeholders
    // exist, so the registrations ID pass never finds a placeholder whose dog
    // holds no local work yet.
    expect(mockCreateReplicatedDogWithRegistrationsRpc.mock.invocationCallOrder[0]).toBeLessThan(
      mockCreateLocalReplicatedDogRegistrationsForDog.mock.invocationCallOrder[0]!
    );
    expect(mockCreateReplicatedDogWithId).not.toHaveBeenCalled();
    expect(mockCreateReplicatedDogRegistrationsForDog).not.toHaveBeenCalled();
    expect(mockCreateMutateAsync).not.toHaveBeenCalled();
  });

  // The dog and its registrations are already queued when the placeholders are
  // written, and the placeholders are only the device's copy for the screen.
  // A failed placeholder write must not report the committed save as failed:
  // the caller would skip onDogCreated, and a retry could create the dog twice
  // (Codex review, MYK9-1090).
  it('reports the queued dog as saved when its placeholders cannot be written', async () => {
    const registrations = [
      {
        organization: 'AKC',
        number: 'SW123456',
        registeredName: 'Beacon Hill Fast Lane',
        type: 'Border Collie',
        status: 'pending',
      },
    ];
    mockCreateLocalReplicatedDogRegistrationsForDog.mockRejectedValue(
      new Error('QuotaExceededError')
    );
    const { result } = renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });

    let saved: Awaited<ReturnType<typeof result.current.addDogOfflineFirst>> | undefined;
    await act(async () => {
      saved = await result.current.addDogOfflineFirst({ ...baseDogInput, registrations });
    });

    expect(mockCreateReplicatedDogWithRegistrationsRpc).toHaveBeenCalledTimes(1);
    expect(saved).toEqual(expect.objectContaining({ name: 'Biscuit' }));
  });
});

// MYK9-90 review round 3, finding 3 — REALISTIC-DATA proof.
//
// `updateDog` returns a locally-mapped dog straight to `DogDialogs`, which
// replaces detail state with it. Breed is resolved from `dog_registrations`, so
// mapping a bare replicated row yields "Breed not set" for a registered dog.
//
// The round-2 fix hydrated from `replicatedDogRegistrationsTable` ALONE, which
// is inert in production: that table's `sync()` is a no-op and server reads are
// never written into it, so it only holds registrations created locally. These
// tests therefore model production — the LOCAL table returns nothing and the
// registrations exist only on the server. A fixture that seeded the local table
// would have passed against the broken code.
describe('useDogStoreCompat.updateDog — breed survives the local re-map', () => {
  const serverRegistration = {
    id: 'reg-akc',
    dog_id: 'dog-1',
    created_at: '2024-01-01T00:00:00Z',
    organization: 'AKC',
    registered_name: 'Ziva of the North',
    registration_number: 'DN61191906',
    breed: 'Belgian Malinois',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateReplicatedDog.mockResolvedValue('mutation-1');
    mockGetReplicatedDogById.mockResolvedValue({
      id: 'dog-1',
      name: 'Ziva',
      callName: 'Ziva',
      breed: 'Belgian Malinois',
      ownerId: 'person-1',
    });
    // Production reality: the replica holds no server-originated registrations.
    mockGetRegistrationsForDogs.mockResolvedValue([]);
    // The dogs query has already loaded this dog WITH its registrations, which
    // is where the immediate return now gets the breed from.
    mockDogsQueryData.mockReturnValue([
      {
        id: 'dog-1',
        name: 'Ziva',
        call_name: 'Ziva',
        owner_id: 'person-1',
        registrations: [serverRegistration],
      },
    ]);
  });

  it('keeps the breed for a dog whose registrations came from the SERVER', async () => {
    const { result } = renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });

    const updated = await result.current.updateDog('dog-1', { callName: 'Zee' });

    expect(getDogBreedLabel(updated!)).toBe('Belgian Malinois');
    expect(updated?.breed).toBe('Belgian Malinois');
  });

  // MYK9-90 review round 4, finding 3. `updateDog` is local-first: a
  // call-name-only edit at a venue must not wait on PostgREST to fail or time
  // out before the UI updates.
  it('does NOT hit the network on the save path', async () => {
    let networkCalled = false;
    mockServerRegistrationsIn.mockImplementation(() => {
      networkCalled = true;
      return new Promise(() => {}); // never settles — a hung venue connection
    });

    const { result } = renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });

    // Would hang forever if the save path awaited the registration read.
    const updated = await result.current.updateDog('dog-1', { callName: 'Zee' });

    expect(updated?.callName).toBe('Zee');
    expect(getDogBreedLabel(updated!)).toBe('Belgian Malinois');
    expect(networkCalled).toBe(false);
  });

  it('reports no breed for an unregistered dog with none stored', async () => {
    mockGetReplicatedDogById.mockResolvedValue({
      id: 'dog-1',
      name: 'Ziva',
      callName: 'Ziva',
      breed: '',
      ownerId: 'person-1',
    });
    mockDogsQueryData.mockReturnValue([
      { id: 'dog-1', name: 'Ziva', call_name: 'Ziva', owner_id: 'person-1', registrations: [] },
    ]);

    const { result } = renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });
    const updated = await result.current.updateDog('dog-1', { callName: 'Zee' });

    expect(getDogBreedLabel(updated!)).toBe(BREED_NOT_SET);
  });

  it('does not call an unread registration list complete (MYK9-3694)', async () => {
    mockDogsQueryData.mockReturnValue([
      {
        id: 'dog-1',
        name: 'Ziva',
        call_name: 'Ziva',
        owner_id: 'person-1',
        registrations: [],
        registrations_read_complete: false,
      },
    ]);

    const { result } = renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });
    const updated = await result.current.updateDog('dog-1', { callName: 'Zee' });

    expect(updated?.registrationsReadComplete).toBe(false);
    expect(updated?.unregisteredBreed).toBeUndefined();
  });

  // MYK9-90 review round 5. React Query keeps serving an invalidated-but-
  // INACTIVE query's old data, so `registrationsByDog` can still hold a
  // registration the user just deleted. A loaded dogs list that shows zero
  // registrations is authoritative and must win over that stale cache.
  it('does not resurrect a deleted registration when an UNRELATED field is edited', async () => {
    // The dogs query has refreshed after the deletion: the dog is present, with
    // an authoritative empty registration list.
    mockDogsQueryData.mockReturnValue([
      {
        id: 'dog-1',
        name: 'Ziva',
        call_name: 'Ziva',
        owner_id: 'person-1',
        registrations: [],
      },
    ]);
    // The dog row's breed differs from the deleted registration's.
    mockGetReplicatedDogById.mockResolvedValue({
      id: 'dog-1',
      name: 'Ziva',
      callName: 'Ziva',
      breed: 'Dutch Shepherd',
      ownerId: 'person-1',
    });

    // ...but the per-dog registrations query is invalidated-and-inactive, so it
    // still serves the deleted row.
    const staleQueryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    staleQueryClient.setQueryData(queryKeys.registrationsByDog('dog-1'), {
      rows: [serverRegistration],
      source: 'server',
    });
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: staleQueryClient }, children);

    const { result } = renderHook(() => useDogStoreCompat(), { wrapper });

    // Edit something that has nothing to do with registrations.
    const updated = await result.current.updateDog('dog-1', { callName: 'Zee' });

    expect(updated?.callName).toBe('Zee');
    expect(updated?.registrations).toEqual([]);
    // MYK9-3694: with no registration left, the breed stored on the dog shows
    // (owner, 2026-12-28). It is the dog row's value, not the cached registration.
    expect(updated?.breed).toBe('Dutch Shepherd');
    expect(getDogBreedLabel(updated!)).toBe('Dutch Shepherd');
  });

  it('keeps the cached registration when the dog-list registration read is incomplete', async () => {
    mockDogsQueryData.mockReturnValue([
      {
        id: 'dog-1',
        name: 'Ziva',
        call_name: 'Ziva',
        owner_id: 'person-1',
        registrations: [],
        registrations_read_complete: false,
      },
    ]);

    const staleQueryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    staleQueryClient.setQueryData(queryKeys.registrationsByDog('dog-1'), {
      rows: [serverRegistration],
      source: 'server',
    });
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: staleQueryClient }, children);

    const { result } = renderHook(() => useDogStoreCompat(), { wrapper });
    const updated = await result.current.updateDog('dog-1', { callName: 'Zee' });

    expect(updated?.callName).toBe('Zee');
    expect(getDogBreedLabel(updated!)).toBe('Belgian Malinois');
    expect(updated?.registrations?.[0]?.breed).toBe('Belgian Malinois');
  });

  it('keeps known loaded registrations when an incomplete read has no cache', async () => {
    const loadedRegistration = {
      id: 'reg-akc',
      organization: 'AKC',
      registeredName: 'Ziva of the North',
      registrationNumber: 'DN61191906',
      breed: 'Belgian Malinois',
      status: 'Active' as const,
    };
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    expect(
      cachedRegistrationRowsForDog(
        'dog-1',
        [
          {
            id: 'dog-1',
            name: 'Ziva',
            breed: 'Belgian Malinois',
            sex: 'female',
            ownerId: 'person-1',
            registrations: [loadedRegistration],
            registrationsReadComplete: false,
          } satisfies Dog,
        ],
        queryClient
      )
    ).toEqual([loadedRegistration]);
  });
});

describe('cachedRegistrationRowsForDog', () => {
  it('uses the per-dog cache when the dog is absent from the loaded list', () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(queryKeys.registrationsByDog('dog-1'), {
      rows: [{ id: 'reg-akc', breed: 'Belgian Malinois' }],
      source: 'server',
    });

    expect(cachedRegistrationRowsForDog('dog-1', [], queryClient)).toEqual([
      { id: 'reg-akc', breed: 'Belgian Malinois' },
    ]);
  });

  it('does not treat an offline device copy as better than the loaded list', () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(queryKeys.registrationsByDog('dog-1'), {
      rows: [{ id: 'reg-old', breed: 'Beagle' }],
      source: 'device',
    });

    expect(cachedRegistrationRowsForDog('dog-1', [], queryClient)).toEqual([]);
  });
});

describe('useDogStoreCompat.updateDog — one normalized value reaches both destinations', () => {
  let queuedPayload: Record<string, unknown> | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    queuedPayload = undefined;
    // The queued UPDATE payload is built by the REAL table from the merged row, so
    // "what reaches the server" is measured, not restated by a stub.
    mockUpdateReplicatedDog.mockImplementation(
      async (_id: string, patch: Record<string, unknown>) => {
        const { ReplicatedDogsTable } = await vi.importActual<
          typeof import('@/services/replication/ReplicatedDogsTable')
        >('@/services/replication/ReplicatedDogsTable');
        const current = await mockGetReplicatedDogById();
        queuedPayload = (
          new ReplicatedDogsTable() as unknown as {
            toSupabaseRow: (dog: unknown) => Record<string, unknown>;
          }
        ).toSupabaseRow({ ...current, ...patch });
        return 'mutation-1';
      }
    );
    mockGetReplicatedDogById.mockResolvedValue({
      id: 'dog-123',
      name: 'Biscuit',
      callName: 'Biscuit',
      breed: 'Beagle',
      ownerId: 'person-123',
    });
  });

  // MYK9-90 §5.1 — asserts BOTH destinations in ONE test on purpose. Two tests
  // each checking their own side would both have passed while the values
  // silently disagreed: IndexedDB stored the trimmed "Tera" while Supabase was
  // sent the padded "  Tera  ", so the next server-backed sync reverted the
  // local value. This caller bypasses the form schema, which is the only other
  // place the value is normalized.
  it('sends the identical trimmed call name to IndexedDB and to Supabase', async () => {
    const { result } = renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });

    await act(async () => {
      await result.current.updateDog('dog-123', { callName: '  Tera  ' });
    });

    // One call: the local write and the queued UPDATE are the same step.
    expect(mockUpdateReplicatedDog).toHaveBeenCalledTimes(1);

    const indexedDbCallName = (
      mockUpdateReplicatedDog.mock.calls[0]?.[1] as { callName?: string } | undefined
    )?.callName;
    const supabaseCallName = queuedPayload?.call_name;

    // The invariant: one value, not two that happen to look similar.
    expect(indexedDbCallName).toBe(supabaseCallName);
    expect(indexedDbCallName).toBe('Tera');
  });

  it('still skips a whitespace-only call name on both destinations', async () => {
    const { result } = renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });

    await act(async () => {
      await result.current.updateDog('dog-123', { callName: '   ', breed: 'Border Collie' });
    });

    const localPatch = mockUpdateReplicatedDog.mock.calls[0]?.[1] as {
      callName?: string;
      breed?: string;
    };
    const dbPatch = queuedPayload;

    // Neither clears the required identifier; the rest of the edit still lands.
    expect(localPatch).not.toHaveProperty('callName');
    expect(dbPatch?.call_name).toBe('Biscuit');
    expect(localPatch?.breed).toBe('Border Collie');
    expect(dbPatch?.breed).toBe('Border Collie');
  });

  /**
   * Reads the one patch that each destination actually received. Every test
   * below asserts across both in a single test on purpose: split into a
   * "writes X to IndexedDB" test and a "writes X to Supabase" test, both pass
   * while the two values disagree, which is exactly the bug being pinned.
   */
  const bothDestinations = () => ({
    local: mockUpdateReplicatedDog.mock.calls[0]?.[1] as Record<string, unknown> | undefined,
    db: queuedPayload,
  });

  it('marks a dog deceased in IndexedDB and in Supabase, not just in Supabase', async () => {
    const { result } = renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });

    await act(async () => {
      await result.current.updateDog('dog-123', {
        status: 'deceased',
        deceasedDate: '2026-07-01',
      });
    });

    const { local, db } = bothDestinations();

    // The status itself: the local row used to keep its previous value while
    // Supabase moved on, so an offline read disagreed with the server read until
    // some unrelated refetch happened to overwrite it.
    expect(local?.status).toBe('deceased');
    expect(db?.status).toBe('deceased');
    expect(local?.status).toBe(db?.status);

    // And the date behind it, so the next edit does not round-trip the gap back
    // to the server as `deceased_date: null`.
    expect(local?.deceasedDate).toBe('2026-07-01');
    expect(db?.deceased_date).toBe('2026-07-01');
    expect(local?.deceasedDate).toBe(db?.deceased_date);

    // `deceased` stays derived, never a second stored copy of the status.
    expect(db?.deceased).toBe(true);
    expect(local).not.toHaveProperty('deceased');
  });

  it('retires a dog on both destinations and clears the deceased date with it', async () => {
    mockGetReplicatedDogById.mockResolvedValue({
      id: 'dog-123',
      name: 'Biscuit',
      callName: 'Biscuit',
      breed: 'Beagle',
      ownerId: 'person-123',
      status: 'deceased',
      deceasedDate: '2026-07-01',
    });

    const { result } = renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });

    await act(async () => {
      await result.current.updateDog('dog-123', { status: 'retired' });
    });

    const { local, db } = bothDestinations();

    expect(local?.status).toBe('retired');
    expect(db?.status).toBe('retired');
    // Both key the date off the status, so neither is left holding a deceased
    // date for a dog the other one considers retired.
    expect(local?.deceasedDate).toBeUndefined();
    expect(db?.deceased_date).toBeNull();
    expect(db?.deceased).toBe(false);
  });

  it('drops a stale deceased date when the status moves off deceased', async () => {
    // The realistic shape of this edit, and the one the first retire test missed
    // by omitting the date: a caller that sends `deceasedDate` alongside
    // `status` sends BOTH — the old date rides along with
    // the new status. Passing it through would store `deceased: false` next to a
    // populated `deceased_date`: a row contradicting itself, on both paths.
    mockGetReplicatedDogById.mockResolvedValue({
      id: 'dog-123',
      name: 'Biscuit',
      callName: 'Biscuit',
      breed: 'Beagle',
      ownerId: 'person-123',
      status: 'deceased',
      deceasedDate: '2026-07-01',
    });

    const { result } = renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });

    await act(async () => {
      await result.current.updateDog('dog-123', {
        status: 'retired',
        deceasedDate: '2026-07-01',
      });
    });

    const { local, db } = bothDestinations();

    expect(db?.deceased).toBe(false);
    expect(db?.deceased_date).toBeNull();
    expect(local?.deceasedDate).toBeUndefined();
  });

  it('treats a 0 measurement as cleared on both destinations', async () => {
    // Seed real values so "cleared" is observable in the merged local row rather
    // than indistinguishable from a field that was never there.
    mockGetReplicatedDogById.mockResolvedValue({
      id: 'dog-123',
      name: 'Biscuit',
      callName: 'Biscuit',
      breed: 'Beagle',
      ownerId: 'person-123',
      weight: '30',
      height: '15',
    });

    const { result } = renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });

    await act(async () => {
      await result.current.updateDog('dog-123', { weight: 0, height: 0 });
    });

    const { local, db } = bothDestinations();

    // Supabase nulled a 0 while IndexedDB stored the string "0" — one "no
    // weight", one weight of zero.
    expect(db?.weight).toBeNull();
    expect(db?.height).toBeNull();
    expect(local?.weight).toBeUndefined();
    expect(local?.height).toBeUndefined();
  });

  it('treats a blank sex as cleared on both destinations', async () => {
    mockGetReplicatedDogById.mockResolvedValue({
      id: 'dog-123',
      name: 'Biscuit',
      callName: 'Biscuit',
      breed: 'Beagle',
      ownerId: 'person-123',
      sex: 'female',
    });

    const { result } = renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });

    await act(async () => {
      // Only reachable from a caller that bypasses the form schema, which is
      // where this whole mapper pair gets its ill-formed input.
      await result.current.updateDog('dog-123', { sex: '' as 'male' | 'female' });
    });

    const { local, db } = bothDestinations();

    expect(db?.sex).toBeNull();
    expect(local?.sex).toBeUndefined();
  });
});

describe('useDogStoreCompat roster gating (MYK9-2975)', () => {
  beforeEach(() => {
    mockUseDogsQuery.mockClear();
  });

  it('reads the dog roster by default', () => {
    renderHook(() => useDogStoreCompat(), { wrapper: makeWrapper() });
    expect(mockUseDogsQuery).toHaveBeenCalledWith({ enabled: true });
  });

  it('holds the roster read when disabled', () => {
    renderHook(() => useDogStoreCompat({ enabled: false }), { wrapper: makeWrapper() });
    expect(mockUseDogsQuery).toHaveBeenCalledWith({ enabled: false });
    expect(mockUseDogsQuery).not.toHaveBeenCalledWith({ enabled: true });
  });
});
