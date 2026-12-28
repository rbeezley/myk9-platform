import { create } from 'zustand';
import {
  replicatedTrialsTable,
  replicatedClassesTable,
  type ReplicatedTrial,
} from '@/services/replication';
import { reportDebug } from '@/utils/standardizedErrorHandler';
import { syncReplicatedShowDates } from './deriveShowDatesFromTrials';
import { indexById, mergeById } from './mergeById';
import { followWizardTrialNumber } from '@/utils/wizardTrialNames';

import type {
  SyncableTrial,
  SyncableTrialClass,
  TrialInput,
  TrialClassInput,
  TrialStore,
  Trial,
} from './trial-store-types';

// Re-export types for external consumers
export type {
  Trial,
  TrialClass,
  SyncableTrial,
  SyncableTrialClass,
  TrialInput,
  TrialClassInput,
} from './trial-store-types';

import {
  trialClassToReplicated,
  mergeTrialClassData,
  replicatedToTrial,
  mergeTrialData,
  shouldUseMockTrials,
  mockTrials,
  trialStatusChanged,
  actualTimeChanged,
} from './trial-store-helpers';

export const useTrialStore = create<TrialStore>()((set, get) => ({
  // Initial state
  trials: shouldUseMockTrials() ? mockTrials : [],
  selectedTrialId: shouldUseMockTrials() ? mockTrials[0]?.id || null : null,
  trialClasses: {},
  isLoading: false,
  error: null,
  trialsReadStatus: 'idle',
  trialsReadError: null,
  trialsHasConfirmedSnapshot: false,
  trialClassesReadStatus: 'idle',
  trialClassesReadError: null,
  trialClassesHasConfirmedSnapshot: false,
  _unsubscribe: null,
  _unsubscribeClasses: null,

  // Local-First Implementation
  addTrial: async (trialData: TrialInput, userId: string): Promise<SyncableTrial> => {
    try {
      set({ isLoading: true, error: null });

      // Create in replicated table (handles ID generation and sync)
      const id = crypto.randomUUID();
      const replicatedTrial: ReplicatedTrial = {
        id,
        showId: trialData.showId,
        name: trialData.name,
        date: trialData.trialDate,
        trialNumber: trialData.trialNumber,
        status: trialData.status,
        trialType: trialData.trialType,
        plannedStartTime: trialData.plannedStartTime,
        actualStartTime: trialData.timeStarted,
        actualEndTime: trialData.timeEnded,
        eventNumber: trialData.eventNumber,
        displayOrder: trialData.order ? parseInt(trialData.order, 10) : 0,
        category: trialData.type,
        imageUrl: trialData.image,
        registryId: trialData.registryId,
        timezone: trialData.timezone,
        maxTotalEntries: trialData.maxTotalEntries ?? undefined,
        _version: 1,
        _lastModified: new Date(),
        _lastModifiedBy: userId,
        _syncStatus: 'pending',
        _localOnly: true,
      };

      const savedReplicated = await replicatedTrialsTable.createTrial(replicatedTrial);
      await syncReplicatedShowDates(trialData.showId);

      const newTrial: SyncableTrial = {
        ...replicatedToTrial(savedReplicated),
        showName: trialData.showName || '',
      };

      // Optimistic update - add to store immediately
      set(state => ({
        trials: [...state.trials, newTrial],
        selectedTrialId: id,
        isLoading: false,
      }));

      return newTrial;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to add trial';
      set({ error: errorMessage, isLoading: false });
      throw error;
    }
  },

  updateTrial: async (
    id: string,
    updates: Partial<TrialInput>,
    userId: string
  ): Promise<SyncableTrial | null> => {
    try {
      set({ isLoading: true, error: null });

      // An unknown trial must FAIL, not resolve: a caller (the edit panel) closes on success, so
      // a silent null reads as "saved" while nothing was written.
      const currentTrial = get().trials.find(t => t.id === id);
      if (!currentTrial) {
        throw new Error(`Trial with id ${id} not found`);
      }

      // Get current replicated data and update
      const currentReplicated = await replicatedTrialsTable.get(id);
      // Build update object with only defined values to satisfy exactOptionalPropertyTypes
      const replicatedUpdates: Partial<ReplicatedTrial> = {
        _lastModified: new Date(),
        _syncStatus: 'pending',
      };
      if (updates.showId !== undefined) replicatedUpdates.showId = updates.showId;
      if (updates.name !== undefined) replicatedUpdates.name = updates.name;
      if (updates.trialDate !== undefined) replicatedUpdates.date = updates.trialDate;
      // MYK9-2706: a renamed trial whose number is still the wizard's day label takes the new
      // name, or Entry Forms keeps showing the old day. Any other number is the secretary's.
      const nextTrialNumber = followWizardTrialNumber(currentTrial, updates);
      if (nextTrialNumber !== undefined) replicatedUpdates.trialNumber = nextTrialNumber;
      // MYK9-2450: status and the actual times are sent only when this save changed them. The
      // edit panel submits the whole trial, and an old copy must not reopen a closed trial.
      if (trialStatusChanged(updates.status, currentTrial.status))
        replicatedUpdates.status = updates.status;
      if (updates.trialType !== undefined) replicatedUpdates.trialType = updates.trialType;
      if (updates.plannedStartTime !== undefined)
        replicatedUpdates.plannedStartTime = updates.plannedStartTime;
      // Blank means "cleared": an explicit undefined reaches the row as NULL, where '' would
      // be rejected by the timestamptz column at sync (MYK9-1086).
      if (actualTimeChanged(updates.timeStarted, currentTrial.timeStarted))
        replicatedUpdates.actualStartTime = updates.timeStarted || undefined;
      if (actualTimeChanged(updates.timeEnded, currentTrial.timeEnded))
        replicatedUpdates.actualEndTime = updates.timeEnded || undefined;
      if (updates.eventNumber !== undefined) replicatedUpdates.eventNumber = updates.eventNumber;
      if (updates.order !== undefined)
        replicatedUpdates.displayOrder = updates.order ? parseInt(updates.order, 10) : 0;
      if (updates.type !== undefined) replicatedUpdates.category = updates.type;
      if (updates.image !== undefined) replicatedUpdates.imageUrl = updates.image;
      if (updates.autoCompleteStaleClasses != null)
        replicatedUpdates.autoCompleteStaleClasses = updates.autoCompleteStaleClasses;
      // MYK9-3672: null is "cleared"; an explicit undefined reaches the row as NULL.
      if (updates.maxTotalEntries !== undefined)
        replicatedUpdates.maxTotalEntries = updates.maxTotalEntries ?? undefined;

      if (currentReplicated) {
        await replicatedTrialsTable.updateTrial(id, {
          ...replicatedUpdates,
          _version: (currentReplicated._version || 0) + 1,
        });
        // MYK9-2131: a moved day, or a trial moved to another show, changes show dates.
        if (updates.trialDate !== undefined || updates.showId !== undefined) {
          await syncReplicatedShowDates(updates.showId ?? currentReplicated.showId);
          if (updates.showId !== undefined && updates.showId !== currentReplicated.showId) {
            await syncReplicatedShowDates(currentReplicated.showId);
          }
        }
      }

      // Create updated trial with incremented version
      // Filter out undefined values from updates to satisfy exactOptionalPropertyTypes
      const definedUpdates: Partial<SyncableTrial> = {};
      if (updates.showId !== undefined) definedUpdates.showId = updates.showId;
      if (updates.showName !== undefined) definedUpdates.showName = updates.showName;
      if (updates.name !== undefined) definedUpdates.name = updates.name;
      if (updates.trialDate !== undefined) definedUpdates.trialDate = updates.trialDate;
      if (nextTrialNumber !== undefined) definedUpdates.trialNumber = nextTrialNumber;
      if (updates.status !== undefined) definedUpdates.status = updates.status;
      if (updates.eventNumber !== undefined) definedUpdates.eventNumber = updates.eventNumber;
      if (updates.type !== undefined) definedUpdates.type = updates.type;
      if (updates.trialType !== undefined) definedUpdates.trialType = updates.trialType;
      if (updates.plannedStartTime !== undefined)
        definedUpdates.plannedStartTime = updates.plannedStartTime;
      if (updates.order !== undefined) definedUpdates.order = updates.order;
      if (updates.image !== undefined) definedUpdates.image = updates.image;
      if (updates.autoCompleteStaleClasses != null)
        definedUpdates.autoCompleteStaleClasses = updates.autoCompleteStaleClasses;
      if (updates.maxTotalEntries !== undefined)
        definedUpdates.maxTotalEntries = updates.maxTotalEntries;
      if (updates.timeStarted !== undefined) definedUpdates.timeStarted = updates.timeStarted;
      if (updates.timeEnded !== undefined) definedUpdates.timeEnded = updates.timeEnded;

      const updatedTrial: SyncableTrial = {
        ...currentTrial,
        ...definedUpdates,
        _version: currentTrial._version ? currentTrial._version + 1 : 1,
        _lastModified: new Date(),
        _lastModifiedBy: userId,
        _syncStatus: 'pending',
      };

      // Optimistic update
      set(state => ({
        trials: state.trials.map(t => (t.id === id ? updatedTrial : t)),
        isLoading: false,
      }));

      return updatedTrial;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to update trial';
      set({ error: errorMessage, isLoading: false });
      throw error;
    }
  },

  getTrialById: (id: string): SyncableTrial | null => {
    return get().trials.find(t => t.id === id) || null;
  },

  getTrialsByShow: (showId: string): SyncableTrial[] => {
    return get().trials.filter(t => t.showId === showId);
  },

  // Data Management
  setTrials: trials => set({ trials }),

  loadTrials: async (): Promise<void> => {
    try {
      set({
        isLoading: true,
        error: null,
        trialsReadStatus: 'loading',
        trialsReadError: null,
      });

      if (shouldUseMockTrials()) {
        set({
          trials: mockTrials,
          isLoading: false,
          trialsReadStatus: 'ready',
          trialsReadError: null,
          trialsHasConfirmedSnapshot: true,
        });
      } else {
        // Load from replicated table (IndexedDB)
        const result = await replicatedTrialsTable.getAllWithStatus();
        if (!result.ok) {
          const readError =
            result.error instanceof Error ? result.error.message : 'Failed to load trials';
          set({
            isLoading: false,
            trialsReadStatus: 'error',
            trialsReadError: readError,
          });
          return;
        }

        const replicatedTrials = result.rows;
        const currentTrials = get().trials;

        // Merge replicated data with existing local-only fields
        const mergedTrials = mergeById(replicatedTrials, currentTrials, mergeTrialData);

        set({
          trials: mergedTrials,
          isLoading: false,
          trialsReadStatus: 'ready',
          trialsReadError: null,
          trialsHasConfirmedSnapshot: true,
        });
        reportDebug('store', 'Loaded trials from replicated table', { count: mergedTrials.length });
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to load trials';
      set({
        error: errorMessage,
        isLoading: false,
        trialsReadStatus: 'error',
        trialsReadError: errorMessage,
      });
    }
  },

  loadTrialClasses: async (): Promise<void> => {
    try {
      if (shouldUseMockTrials()) {
        set({
          trialClassesReadStatus: 'ready',
          trialClassesReadError: null,
          trialClassesHasConfirmedSnapshot: true,
        });
        return;
      }

      set({ trialClassesReadStatus: 'loading', trialClassesReadError: null });
      const result = await replicatedClassesTable.getAllWithStatus();
      if (!result.ok) {
        const readError =
          result.error instanceof Error ? result.error.message : 'Failed to load trial classes';
        set({ trialClassesReadStatus: 'error', trialClassesReadError: readError });
        return;
      }

      const allClasses = result.rows;
      const currentClasses = get().trialClasses;

      // Group classes by trialId, merging with existing local data
      const grouped: Record<string, SyncableTrialClass[]> = {};
      const currentByTrial = new Map<string, Map<string, SyncableTrialClass>>();
      for (const replicated of allClasses) {
        const trialId = replicated.trialId || replicated.trial_id;
        if (!trialId) continue;

        let currentById = currentByTrial.get(trialId);
        if (!currentById) {
          currentById = indexById(currentClasses[trialId] ?? []);
          currentByTrial.set(trialId, currentById);
        }
        const existing = currentById.get(replicated.id);
        const merged = mergeTrialClassData(replicated, existing);

        if (!grouped[trialId]) grouped[trialId] = [];
        grouped[trialId].push(merged);
      }

      set({
        trialClasses: grouped,
        trialClassesReadStatus: 'ready',
        trialClassesReadError: null,
        trialClassesHasConfirmedSnapshot: true,
      });
      reportDebug('store', 'Loaded trial classes from replicated table', {
        trialCount: Object.keys(grouped).length,
        classCount: allClasses.length,
      });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to load trial classes';
      set({
        error: errorMessage,
        trialClassesReadStatus: 'error',
        trialClassesReadError: errorMessage,
      });
    }
  },

  // Sync Status
  getSyncStatus: (id: string): 'synced' | 'pending' | 'error' | 'conflict' => {
    const trial = get().trials.find(t => t.id === id);
    return trial?._syncStatus || 'synced';
  },

  // Legacy methods for compatibility
  addTrialLegacy: trial =>
    set(state => {
      const newId = String(Math.max(0, ...state.trials.map(t => parseInt(t.id, 10) || 0)) + 1);
      const legacyTrial: SyncableTrial = {
        ...trial,
        id: newId,
        _version: 1,
        _lastModified: new Date(),
        _lastModifiedBy: 'legacy-system',
        _syncStatus: 'synced',
        _localOnly: false,
      };
      return {
        trials: [...state.trials, legacyTrial],
        selectedTrialId: newId,
      };
    }),

  updateTrialLegacy: (updatedTrial: Partial<Trial> & { id: string }) =>
    set(state => {
      const newTrials = state.trials.map(trial => {
        if (trial.id === updatedTrial.id) {
          return {
            ...trial,
            ...updatedTrial,
            _version: (trial._version || 1) + 1,
            _lastModified: new Date(),
            _lastModifiedBy: 'legacy-system',
            _syncStatus: 'pending' as const,
          };
        }
        return trial;
      });
      return { trials: newTrials };
    }),

  removeTrial: id =>
    set(state => {
      const { [id]: _removed, ...remainingClasses } = state.trialClasses;
      void _removed; // Suppress unused variable warning
      return {
        trials: state.trials.filter(t => t.id !== id),
        selectedTrialId: state.selectedTrialId === id ? null : state.selectedTrialId,
        trialClasses: remainingClasses,
      };
    }),

  selectTrial: id => set({ selectedTrialId: id }),

  // Local-First Trial Class Implementation
  addTrialClass: async (
    trialId: string,
    trialClassData: TrialClassInput,
    userId: string
  ): Promise<SyncableTrialClass> => {
    try {
      const trial = get().trials.find(t => t.id === trialId);
      if (!trial) {
        throw new Error(`Trial with id ${trialId} not found`);
      }

      // Generate ID and create trial class with sync metadata
      const id = crypto.randomUUID();
      const newTrialClass: SyncableTrialClass = {
        id,
        ...trialClassData,
        // Sync metadata for Local-First architecture
        _version: 1,
        _lastModified: new Date(),
        _lastModifiedBy: userId,
        _syncStatus: 'pending',
        _localOnly: true,
      };

      // Persist first, then update state (matches addTrial/classStore pattern)
      await replicatedClassesTable.set(
        newTrialClass.id,
        trialClassToReplicated(newTrialClass, trialId),
        true
      );

      set(state => {
        const classes = state.trialClasses[trialId] || [];
        return {
          trialClasses: {
            ...state.trialClasses,
            [trialId]: [...classes, newTrialClass],
          },
        };
      });

      return newTrialClass;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to add trial class';
      set({ error: errorMessage });
      throw error;
    }
  },

  updateTrialClass: async (
    trialId: string,
    classId: string,
    updates: Partial<TrialClassInput>,
    userId: string
  ): Promise<SyncableTrialClass | null> => {
    try {
      const classes = get().trialClasses[trialId] || [];
      const currentClass = classes.find(c => c.id === classId);

      if (!currentClass) {
        const error = `Trial class with id ${classId} not found in trial ${trialId}`;
        set({ error });
        return null;
      }

      // Create updated trial class with incremented version
      const updatedClass: SyncableTrialClass = {
        ...currentClass,
        ...updates,
        _version: currentClass._version ? currentClass._version + 1 : 1,
        _lastModified: new Date(),
        _lastModifiedBy: userId,
        _syncStatus: 'pending',
      };

      // Persist first, then update state
      await replicatedClassesTable.set(
        classId,
        trialClassToReplicated(updatedClass, trialId),
        true
      );

      set(state => ({
        trialClasses: {
          ...state.trialClasses,
          [trialId]: (state.trialClasses[trialId] || []).map(c =>
            c.id === classId ? updatedClass : c
          ),
        },
      }));

      return updatedClass;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to update trial class';
      set({ error: errorMessage });
      throw error;
    }
  },

  getTrialClassesByTrial: (trialId: string): SyncableTrialClass[] => {
    return get().trialClasses[trialId] || [];
  },

  // Legacy Trial Class methods
  addTrialClassLegacy: (trialId, trialClass) =>
    set(state => {
      const trial = state.trials.find(t => t.id === trialId);
      if (!trial) return state;

      const classes = state.trialClasses[trialId] || [];
      const newId = String(Math.max(0, ...classes.map(c => parseInt(c.id, 10) || 0)) + 1);

      const legacyClass: SyncableTrialClass = {
        ...trialClass,
        id: newId,
        _version: 1,
        _lastModified: new Date(),
        _lastModifiedBy: 'legacy-system',
        _syncStatus: 'synced',
        _localOnly: false,
      };

      return {
        trialClasses: {
          ...state.trialClasses,
          [trialId]: [...classes, legacyClass],
        },
      };
    }),

  updateTrialClassLegacy: (trialId, trialClass) =>
    set(state => {
      const classes = state.trialClasses[trialId] || [];
      return {
        trialClasses: {
          ...state.trialClasses,
          [trialId]: classes.map(c => {
            if (c.id === trialClass.id) {
              return {
                ...trialClass,
                _version: (c._version || 1) + 1,
                _lastModified: new Date(),
                _lastModifiedBy: 'legacy-system',
                _syncStatus: 'pending' as const,
                _localOnly: false,
              };
            }
            return c;
          }),
        },
      };
    }),

  removeTrialClass: (trialId, classId) =>
    set(state => {
      const classes = state.trialClasses[trialId] || [];
      return {
        trialClasses: {
          ...state.trialClasses,
          [trialId]: classes.filter(c => c.id !== classId),
        },
      };
    }),

  // Subscription Management
  initializeSubscription: () => {
    // Skip if already subscribed or using mock data
    if (get()._unsubscribe || shouldUseMockTrials()) {
      return;
    }

    reportDebug('store', 'Initializing replicated table subscriptions for trials/classes');

    // Subscribe to trial changes
    const unsubTrials = replicatedTrialsTable.subscribe(
      trials => {
        const currentTrials = get().trials;
        const mergedTrials = mergeById(trials, currentTrials, mergeTrialData);
        set({
          trials: mergedTrials,
          trialsReadStatus: 'ready',
          trialsReadError: null,
          trialsHasConfirmedSnapshot: true,
        });
        reportDebug('store', 'Trials updated from replicated table', {
          count: mergedTrials.length,
        });
      },
      {
        emitCurrent: false,
        onError: error => {
          const message = error instanceof Error ? error.message : 'Failed to refresh trials';
          set({ trialsReadStatus: 'error', trialsReadError: message });
        },
      }
    );

    // Subscribe to class changes — group by trialId
    const unsubClasses = replicatedClassesTable.subscribe(
      classes => {
        const currentClasses = get().trialClasses;
        const grouped: Record<string, SyncableTrialClass[]> = {};
        const currentByTrial = new Map<string, Map<string, SyncableTrialClass>>();

        for (const replicated of classes) {
          const trialId = replicated.trialId || replicated.trial_id;
          if (!trialId) continue;

          let currentById = currentByTrial.get(trialId);
          if (!currentById) {
            currentById = indexById(currentClasses[trialId] ?? []);
            currentByTrial.set(trialId, currentById);
          }
          const existing = currentById.get(replicated.id);
          const merged = mergeTrialClassData(replicated, existing);

          if (!grouped[trialId]) grouped[trialId] = [];
          grouped[trialId].push(merged);
        }

        set({
          trialClasses: grouped,
          trialClassesReadStatus: 'ready',
          trialClassesReadError: null,
          trialClassesHasConfirmedSnapshot: true,
        });
        reportDebug('store', 'Trial classes updated from replicated table', {
          trialCount: Object.keys(grouped).length,
        });
      },
      {
        emitCurrent: false,
        onError: error => {
          const message =
            error instanceof Error ? error.message : 'Failed to refresh trial classes';
          set({ trialClassesReadStatus: 'error', trialClassesReadError: message });
        },
      }
    );

    set({ _unsubscribe: unsubTrials, _unsubscribeClasses: unsubClasses });

    // Load initial data
    get().loadTrials();
    get().loadTrialClasses();
  },

  cleanup: () => {
    const unsubTrials = get()._unsubscribe;
    const unsubClasses = get()._unsubscribeClasses;
    if (unsubTrials) unsubTrials();
    if (unsubClasses) unsubClasses();
    set({ _unsubscribe: null, _unsubscribeClasses: null });
    reportDebug('store', 'Cleaned up replicated table subscriptions for trials/classes');
  },
}));
