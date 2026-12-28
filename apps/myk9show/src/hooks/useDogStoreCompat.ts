// Compatibility layer between dogStore and React Query
// Phase 2.1: Dog Store Integration

import { useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { notifications } from '@/lib/notifications';
import type { Dog } from '@/types/dog-types';
import type { DogInput } from '@/store/dogStore';
import {
  useDogsQuery,
  useDogQuery,
  useDogsByOwnerQuery,
  useCreateDogMutation,
  useDogStatisticsQuery,
} from '@/hooks/queries/useDogsDatabase';
import {
  mapDogInputToInsert,
  mapDogInputToReplicated,
  mapDatabaseToDog,
  mapDatabaseDogsArray,
  mapReplicatedDogToDbRow,
  mapPartialDogInputToReplicated,
  mapDogInputToUpdate,
  normalizeDogInputForWrite,
} from '@/services/mappers/dogMappers';
import { replicatedDogsTable } from '@/services/replication/ReplicatedDogsTable';
import { logger } from '@/services/LoggingService';
import { patchCachedDogRows } from '@/hooks/patchCachedDogRows';
import { useDogReplicaForEdit } from '@/hooks/useDogReplicaForEdit';
import { queryKeys } from '@/lib/queryClient';
import { aggregateQueryErrors, aggregateLoadingStates } from '@/hooks/storeCompatUtils';
import { syncDogRegistrations } from '@/hooks/dogStoreCompatHelpers';
import { DEFAULT_REGISTRATION_ORG } from '@/components/dogs/registrationForm';
import { mirrorServerDogRegistrations } from '@/services/database/registrations/replicaMirror';
import { rethrownDogDbError } from '@/hooks/translateDogDbError';
import { FriendlySaveError } from '@/utils/friendlySaveError';
import { supabase } from '@/lib/supabase';
import { selectOwnedDogs } from '@/utils/dogOwnership';
import {
  createRegistrationTimestamps,
  replicatedDogRegistrationsTable,
} from '@/services/replication/ReplicatedDogRegistrationsTable';
import {
  cachedRegistrationRowsForDog,
  cachedRegistrationsAreComplete,
  mapReplicatedDogWithRegistrations,
} from '@/hooks/dogRegistrationHydration';

/**
 * Compatibility hook that provides dogStore-like API using React Query
 * This allows existing components to work unchanged while using the database
 */
export const useDogStoreCompat = ({ enabled = true }: { enabled?: boolean } = {}) => {
  const queryClient = useQueryClient();
  // `enabled: false` holds the full roster read back (MYK9-2975): `isReady` stays false and no
  // error is reported until it runs.
  const dogsQuery = useDogsQuery({ enabled });
  const createMutation = useCreateDogMutation();
  const statisticsQuery = useDogStatisticsQuery();

  // Convert database results to Dog format for backward compatibility
  const dogs = useMemo(() => {
    if (!dogsQuery.data) return [];
    return mapDatabaseDogsArray(dogsQuery.data);
  }, [dogsQuery.data]);

  // Aggregate loading and error states
  const isLoading = aggregateLoadingStates(dogsQuery.isLoading, createMutation.isPending);

  const error = useMemo(
    () => aggregateQueryErrors(dogsQuery.error, createMutation.error),
    [dogsQuery.error, createMutation.error]
  );

  const runDogMutation = async <T>(op: () => Promise<T>): Promise<T> => {
    try {
      return await op();
    } catch (err) {
      throw rethrownDogDbError(err);
    }
  };

  // dogStore-compatible API.
  // Local-first create: write to IndexedDB before the network call so the next
  // dogsQuery refetch finds the new dog in the replication read path alongside
  // any pre-existing dogs. Roll back on failure so the list never shows a dog
  // that didn't reach Supabase.
  //
  // When registrations are provided the create_dog_with_registrations RPC is
  // used so both the dog row and its registrations land in a single PL/pgSQL
  // transaction — a partial failure (dog inserted, registrations failed) is
  // impossible. Without registrations the existing createMutation path handles
  // the write (it carries React Query optimistic-update machinery we don't
  // need to replicate for the simple case).
  const addDog = async (
    dogData: DogInput,
    options: { createdFromShowId?: string | undefined } = {}
  ): Promise<Dog> => {
    const dogId = crypto.randomUUID();

    // MYK9-90 §5.1 — both mappers run BEFORE the local write, not after. They
    // are the layer that rejects a dog with no usable call name (a NOT NULL
    // column), and `mapDogInputToInsert` throws. Called after
    // `replicatedDogsTable.set` it threw from outside the rollback `try` below,
    // leaving a ghost dog in IndexedDB that no cleanup path removed. Nothing is
    // persisted until the payload is known to be acceptable.
    const replicatedDog = mapDogInputToReplicated(dogData, dogId);
    const dbData = {
      ...mapDogInputToInsert(dogData),
      id: dogId,
      ...(options.createdFromShowId && { created_from_show_id: options.createdFromShowId }),
    };

    await replicatedDogsTable.set(dogId, replicatedDog, false);

    try {
      if (dogData.registrations && dogData.registrations.length > 0) {
        const registrationsToCreate = dogData.registrations.filter(r => r.registeredName);
        const createdAts = createRegistrationTimestamps(registrationsToCreate.length);
        const registrationsPayload = registrationsToCreate.map((r, index) => ({
          organization: r.organization || DEFAULT_REGISTRATION_ORG,
          registered_name: r.registeredName,
          registration_number: r.number || '',
          breed: r.type || null,
          status: r.status || 'pending',
          registration_date: r.registrationDate || null,
          created_at: createdAts[index]!,
        }));

        const { data: rpcDogId, error: rpcError } = await supabase.rpc(
          'create_dog_with_registrations',
          {
            p_dog: dbData,
            p_registrations: registrationsPayload,
          }
        );
        if (rpcError) throw rethrownDogDbError(rpcError);

        const savedDogId = typeof rpcDogId === 'string' ? rpcDogId : dogId;
        // The RPC wrote the registrations server-side under ids this device
        // never saw; the registration readers answer from the replica, so
        // copy them in now (its listener refreshes the registration reads).
        await mirrorServerDogRegistrations(savedDogId);
        if (savedDogId !== dogId) {
          await replicatedDogsTable.delete(dogId);
          await queryClient.invalidateQueries({ queryKey: queryKeys.dogs });
          if (dbData.owner_id) {
            queryClient.invalidateQueries({ queryKey: queryKeys.personDogs(dbData.owner_id) });
          }

          const existingLocalDog = await replicatedDogsTable.getDogById(savedDogId);
          const existingLoadedDog = dogs.find(dog => dog.id === savedDogId);

          if (existingLocalDog) {
            return await mapReplicatedDogWithRegistrations(existingLocalDog);
          }

          if (existingLoadedDog) {
            return existingLoadedDog;
          }

          notifications.info('That registration is already on an existing dog.', {
            description: 'Using the existing dog record instead of creating a duplicate.',
          });

          return {
            ...(await mapReplicatedDogWithRegistrations(replicatedDog)),
            id: savedDogId,
          };
        }

        await queryClient.invalidateQueries({ queryKey: queryKeys.dogs });
        if (dbData.owner_id) {
          queryClient.invalidateQueries({ queryKey: queryKeys.personDogs(dbData.owner_id) });
        }
        return await mapReplicatedDogWithRegistrations(replicatedDog);
      }

      const result = await runDogMutation(() => createMutation.mutateAsync(dbData));
      return mapDatabaseToDog(result);
    } catch (err) {
      // Don't mask the original error with an IndexedDB cleanup failure.
      await replicatedDogsTable.delete(dogId).catch(cleanupErr => {
        logger.warn(
          'Failed to roll back IndexedDB after dog creation failure',
          'dogs',
          { dogId },
          cleanupErr as Error
        );
      });
      throw err;
    }
  };

  const addDogOfflineFirst = async (
    dogData: DogInput,
    options: { dependsOn?: string[]; createdFromShowId?: string | undefined } = {}
  ): Promise<Dog> => {
    const dogId = crypto.randomUUID();
    // MUST stay the first statement: `mapDogInputToReplicated` calls
    // `resolveRequiredCallName`, which THROWS on a missing or whitespace-only
    // call name (§5.1). Nothing below it — including the registration mirror —
    // may write to IndexedDB or queue a mutation before that check has run.
    const replicatedDog = mapDogInputToReplicated(dogData, dogId);
    const createOptions = {
      ...(options.dependsOn && { dependsOn: options.dependsOn }),
      ...(options.createdFromShowId && { createdFromShowId: options.createdFromShowId }),
    };

    let registrations: Record<string, unknown>[] = [];
    if (dogData.registrations && dogData.registrations.length > 0) {
      // One set of ordered creation timestamps for the RPC payload and the
      // local placeholders. Without them every registration in the RPC's
      // transaction gets an identical server `created_at` and the primary is
      // decided by a random UUID (MYK9-90 review round 4).
      const createdAts = createRegistrationTimestamps(dogData.registrations.length);
      const registrationRows = dogData.registrations.map((registration, index) => ({
        organization: registration.organization || DEFAULT_REGISTRATION_ORG,
        registered_name: registration.registeredName || null,
        registration_number: registration.number || '',
        breed: registration.type || null,
        status: registration.status || 'pending',
        registration_date: registration.registrationDate || null,
        created_at: createdAts[index] ?? null,
      }));
      // The dog is written dirty and queued BEFORE its placeholders exist, so
      // the registrations ID pass never sees a placeholder whose dog holds no
      // local work yet and prunes it (MYK9-1090). Safe with respect to §5.1:
      // the call-name check above has already thrown by this point.
      const savedDog = await replicatedDogsTable.createDogWithRegistrationsRpc(
        replicatedDog,
        registrationRows,
        createOptions
      );
      // The save is committed once the dog is queued: the registrations travel
      // inside that queued RPC. Placeholders are only the device's copy for
      // the screen, so a failed write is logged, not reported as a failed save
      // (a retry would create the dog twice). The next sync brings the
      // server's rows.
      try {
        const savedRegistrations =
          await replicatedDogRegistrationsTable.createLocalRegistrationsForDog(
            dogId,
            dogData.registrations,
            createdAts
          );
        registrations = savedRegistrations.map(registration =>
          replicatedDogRegistrationsTable.toSupabaseRow(registration)
        );
      } catch (error) {
        logger.warn('Dog queued; its registration placeholders were not written', 'dogs', {
          dogId,
          error: error instanceof Error ? error.message : String(error),
        });
        registrations = registrationRows.map(row => ({ ...row, dog_id: dogId }));
      }

      await queryClient.invalidateQueries({ queryKey: queryKeys.dogs });
      if (savedDog.ownerId) {
        await queryClient.invalidateQueries({ queryKey: queryKeys.personDogs(savedDog.ownerId) });
      }

      return mapDatabaseToDog(mapReplicatedDogToDbRow(savedDog, { registrations }));
    }

    const savedDog = await replicatedDogsTable.createDogWithId(replicatedDog, createOptions);

    await queryClient.invalidateQueries({ queryKey: queryKeys.dogs });
    if (savedDog.ownerId) {
      await queryClient.invalidateQueries({ queryKey: queryKeys.personDogs(savedDog.ownerId) });
    }

    return await mapReplicatedDogWithRegistrations(savedDog);
  };

  const getDogForEdit = useDogReplicaForEdit();

  const updateDog = async (id: string, updates: Partial<DogInput>): Promise<Dog | null> => {
    logger.debug('updateDog called', 'dogs', {
      dogId: id,
      hasRegistrations: !!updates.registrations,
      registrationsCount: updates.registrations?.length || 0,
    });

    // MYK9-90 §5.1 — normalise ONCE, above both writes. The IndexedDB mapper and
    // the Supabase mapper are fed from the same patch, and when each trimmed (or
    // did not) on its own, a padded "  Tera  " was stored trimmed locally and
    // sent padded to the server — so the next server-backed sync reverted the
    // local value. Both mappers below receive this identical normalised patch.
    const normalizedUpdates = normalizeDogInputForWrite(updates);

    // Local write + queued UPDATE in one step (MYK9-1067). `updateDog` marks the
    // row dirty and enqueues the mutation, so an offline edit uploads on reconnect
    // and a permanent rejection lands in failed_mutations with the sync-failed
    // toast. There is deliberately no second, direct PostgREST write: it was
    // fire-and-forget and lost the edit silently whenever it failed.
    const current = await getDogForEdit(id);
    if (!current) return null;
    let localDog: Dog | null = null;
    if (current) {
      const patch = mapPartialDogInputToReplicated(normalizedUpdates);
      await replicatedDogsTable.updateDog(id, patch);
      const updated = { ...current, ...patch };
      // Local-first: resolve the breed from data already in memory rather than
      // awaiting a PostgREST round-trip on the save path.
      localDog = mapDatabaseToDog(
        mapReplicatedDogToDbRow(updated, {
          registrations: cachedRegistrationRowsForDog(id, dogs, queryClient),
          registrationsReadComplete: cachedRegistrationsAreComplete(id, dogs, queryClient),
        })
      );

      // The local write is what the roster reads, so refresh it NOW. Waiting on
      // an upload left the detail page on the old value until reload (MYK9-1061).
      // Offline the invalidation below pauses until reconnect; patch the cached
      // rows so the edit shows now (owners/registrations untouched).
      patchCachedDogRows(queryClient, id, updated.ownerId, mapDogInputToUpdate(normalizedUpdates));
      queryClient.invalidateQueries({ queryKey: queryKeys.dogs });
      if (updated.ownerId) {
        queryClient.invalidateQueries({ queryKey: queryKeys.personDogs(updated.ownerId) });
      }
    }

    if (updates.registrations && updates.registrations.length > 0) {
      try {
        // Each write it makes is queued on the registrations replica, whose
        // listener refreshes the registration reads.
        await syncDogRegistrations(id, updates.registrations);
      } catch (err) {
        logger.error('Failed to update/create registrations', 'dogs', { dogId: id }, err as Error);
        notifications.warning(
          err instanceof FriendlySaveError
            ? `Dog details saved, but not its registrations. ${err.message.replace(/\.$/, '')}.`
            : 'Dog details saved, but registration changes could not be saved. Please try editing registrations again.'
        );
      }
    }

    return localDog;
  };

  const getDogById = (id: string): Dog | null => {
    return dogs.find(dog => dog.id === id) || null;
  };

  const getDogsByOwner = (ownerId: string): Dog[] => {
    return selectOwnedDogs(dogs, ownerId);
  };

  const getSyncStatus = (): 'synced' | 'pending' | 'error' | 'conflict' => {
    if (isLoading) return 'pending';
    if (error) return 'error';
    return 'synced';
  };

  const refetch = () => {
    dogsQuery.refetch();
  };

  return {
    // Data
    dogs,
    isLoading,
    isReady: dogsQuery.data !== undefined,
    rosterError: dogsQuery.error,
    error,

    // Operations (compatible with dogStore API)
    addDog,
    addDogOfflineFirst,
    updateDog,
    getDogById,
    getDogsByOwner,
    getSyncStatus,

    // Additional React Query benefits
    refetch,
    isStale: dogsQuery.isStale,
    isFetching: dogsQuery.isFetching,

    // Statistics
    statistics: statisticsQuery.data,
    isLoadingStatistics: statisticsQuery.isLoading,

    // Individual mutation states for fine-grained control
    isCreating: createMutation.isPending,

    // Legacy compatibility flags
    _usingDatabase: true,
    _reactQueryIntegrated: true,
  };
};

/**
 * Hook for getting a single dog with React Query benefits
 */
export const useDogWithQuery = (id: string, enabled = true) => {
  const dogQuery = useDogQuery(id, enabled);

  const dog = useMemo(() => {
    if (!dogQuery.data) return null;
    return mapDatabaseToDog(dogQuery.data);
  }, [dogQuery.data]);

  return {
    dog,
    isLoading: dogQuery.isLoading,
    error: dogQuery.error?.message || null,
    refetch: dogQuery.refetch,
    isStale: dogQuery.isStale,
  };
};

/**
 * Hook for getting dogs by owner with React Query benefits
 */
export const useOwnerDogsWithQuery = (ownerId: string, enabled = true) => {
  const ownerDogsQuery = useDogsByOwnerQuery(ownerId, enabled);

  const dogs = useMemo(() => {
    if (!ownerDogsQuery.data) return [];
    return mapDatabaseDogsArray(ownerDogsQuery.data);
  }, [ownerDogsQuery.data]);

  return {
    dogs,
    isLoading: ownerDogsQuery.isLoading,
    error: ownerDogsQuery.error?.message || null,
    refetch: ownerDogsQuery.refetch,
    isStale: ownerDogsQuery.isStale,
  };
};
