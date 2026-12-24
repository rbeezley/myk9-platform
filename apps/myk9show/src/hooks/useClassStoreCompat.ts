// Compatibility layer between classStore and React Query - Phase 2.5: Class Store Integration
// Provides classStore-compatible API while using database operations

import { useMemo } from 'react';
import type { ClassInput, SyncableClassData } from '@/store/classStore';
import type { GeneratedClass } from '@/types/class-template-types';
import {
  useClassesQuery,
  useClassQuery,
  useClassesByTrialQuery,
  useCreateClassMutation,
  useUpdateClassMutation,
  useEntriesByClassQuery,
} from '@/hooks/queries/useClassesDatabase';
import {
  mapClassInputToInsert,
  mapClassInputToUpdate,
  mapDatabaseToClass,
  mapDatabaseClassesArray,
  mapDatabaseEntriesArray,
  type DbClassWithRelations,
  type DbEntryWithRelations,
} from '@/services/mappers/classMappers';
import { aggregateQueryErrors, aggregateLoadingStates } from '@/hooks/storeCompatUtils';
import {
  validateClassInput,
  validateClassUpdate,
  addClassesFromTemplateHelper,
} from '@/hooks/classStoreCompatHelpers';

type ClassRowWithoutResultsVerified = Omit<
  DbClassWithRelations,
  | 'results_verified_at'
  | 'results_verified_by'
  | 'results_verified_fingerprint'
  | 'results_inputs_updated_at'
>;

/**
 * The mutation select does not carry the MYK9-1045 results_verified_* columns yet, so
 * they map to null. A row that does carry them keeps its values. The same goes for the
 * server-stamped MYK9-3333 results_inputs_updated_at, which no client reads.
 */
const toDbClassWithRelations = (row: ClassRowWithoutResultsVerified): DbClassWithRelations => ({
  results_verified_at: null,
  results_verified_by: null,
  results_verified_fingerprint: null,
  results_inputs_updated_at: null,
  ...row,
});

/**
 * Compatibility hook that provides classStore-like API using React Query
 * This allows existing components to work unchanged while using the database
 *
 * Classes only, so it runs no entry query (MYK9-3459): the registration wizard and the other
 * callers would otherwise join and map every saved entry. Use an entry query for entries.
 * `getAllClasses` itself still counts entries per class.
 */
export const useClassStoreCompat = () => {
  const classesQuery = useClassesQuery();

  const createClassMutation = useCreateClassMutation();
  const updateClassMutation = useUpdateClassMutation();

  // Convert database results to classStore format for backward compatibility
  const classes = useMemo(() => {
    if (!classesQuery.data) return [];
    return mapDatabaseClassesArray(classesQuery.data as unknown as DbClassWithRelations[]);
  }, [classesQuery.data]);

  // Aggregate loading and error states
  const isLoading = aggregateLoadingStates(
    classesQuery.isLoading,
    createClassMutation.isPending,
    updateClassMutation.isPending
  );

  const error = useMemo(
    () =>
      aggregateQueryErrors(
        classesQuery.error,
        createClassMutation.error,
        updateClassMutation.error
      ),
    [classesQuery.error, createClassMutation.error, updateClassMutation.error]
  );

  // ===== CLASS OPERATIONS =====

  const addClass = async (classData: ClassInput): Promise<SyncableClassData> => {
    validateClassInput(classData);
    const dbData = mapClassInputToInsert(classData);
    const result = await createClassMutation.mutateAsync(dbData);
    return mapDatabaseToClass(toDbClassWithRelations(result));
  };

  const updateClass = async (
    id: string,
    updates: Partial<ClassInput>
  ): Promise<SyncableClassData | null> => {
    validateClassUpdate(id, updates);
    const dbUpdates = mapClassInputToUpdate(updates);
    const result = await updateClassMutation.mutateAsync({ id, updates: dbUpdates });
    return result ? mapDatabaseToClass(toDbClassWithRelations(result)) : null;
  };

  const getClassById = (id: string): SyncableClassData | null => {
    return classes.find(cls => cls.id === id) || null;
  };

  const getClassesByTrialId = (trialId: string): SyncableClassData[] => {
    return classes.filter(cls => cls.trialId === trialId);
  };

  // ===== UTILITY FUNCTIONS =====

  const getSyncStatus = (): 'synced' | 'pending' | 'error' | 'conflict' => {
    if (isLoading) return 'pending';
    if (error) return 'error';
    return 'synced';
  };

  const refetch = () => {
    classesQuery.refetch();
  };

  // Legacy compatibility methods (no-op implementations)
  const setClasses = () => {};
  const loadClasses = async (): Promise<void> => {
    await refetch();
  };
  const setSelectedClassId = () => {};

  // Template method — delegates to helper
  const addClassesFromTemplate = (trialId: string, generatedClasses: GeneratedClass[]) =>
    addClassesFromTemplateHelper(trialId, generatedClasses, addClass);

  // Legacy methods for backward compatibility (deprecated)
  const addClassLegacy = () => {};
  const updateClassLegacy = () => {};
  const deleteClassLegacy = () => {};

  return {
    // Data
    classes,
    selectedClassId: null,
    isLoading,
    error,

    // Class Operations (compatible with classStore API)
    addClass,
    updateClass,
    getClassById,
    getClassesByTrialId,

    // Data Management (deprecated in database mode)
    setClasses,
    loadClasses,

    // Sync Status
    getSyncStatus,

    // Selection (deprecated - should be component level)
    setSelectedClassId,

    // Template methods
    addClassesFromTemplate,

    // Legacy methods (deprecated)
    addClassLegacy,
    updateClassLegacy,
    deleteClassLegacy,

    // Additional React Query benefits
    refetch,
    isStale: classesQuery.isStale,
    isFetching: classesQuery.isFetching,

    // Individual mutation states for fine-grained control
    isCreatingClass: createClassMutation.isPending,
    isUpdatingClass: updateClassMutation.isPending,

    // Legacy compatibility flags
    _usingDatabase: true,
    _reactQueryIntegrated: true,
  };
};

/**
 * Hook for getting a single class with React Query benefits
 */
export const useClassWithQuery = (id: string, enabled = true) => {
  const classQuery = useClassQuery(id, enabled);

  const classData = useMemo(() => {
    if (!classQuery.data) return null;
    return mapDatabaseToClass(classQuery.data as unknown as DbClassWithRelations);
  }, [classQuery.data]);

  return {
    class: classData,
    isLoading: classQuery.isLoading,
    error: classQuery.error?.message || null,
    refetch: classQuery.refetch,
    isStale: classQuery.isStale,
  };
};

/**
 * Hook for getting classes by trial with React Query benefits
 */
export const useTrialClassesWithQuery = (trialId: string, enabled = true) => {
  const trialClassesQuery = useClassesByTrialQuery(trialId, enabled);

  const classes = useMemo(() => {
    if (!trialClassesQuery.data) return [];
    return mapDatabaseClassesArray(trialClassesQuery.data as unknown as DbClassWithRelations[]);
  }, [trialClassesQuery.data]);

  return {
    classes,
    isLoading: trialClassesQuery.isLoading,
    error: trialClassesQuery.error?.message || null,
    refetch: trialClassesQuery.refetch,
    isStale: trialClassesQuery.isStale,
  };
};

/**
 * Hook for getting entries by class with React Query benefits
 */
export const useClassEntriesWithQuery = (classId: string, enabled = true) => {
  const classEntriesQuery = useEntriesByClassQuery(classId, enabled);

  const entries = useMemo(() => {
    if (!classEntriesQuery.data) return [];
    return mapDatabaseEntriesArray(classEntriesQuery.data as unknown as DbEntryWithRelations[]);
  }, [classEntriesQuery.data]);

  return {
    entries,
    isLoading: classEntriesQuery.isLoading,
    error: classEntriesQuery.error?.message || null,
    refetch: classEntriesQuery.refetch,
    isStale: classEntriesQuery.isStale,
  };
};
