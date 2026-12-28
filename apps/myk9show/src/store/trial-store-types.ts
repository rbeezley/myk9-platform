import type { Trial, TrialClass } from '@/components/trials/types/trial.types';
import type { ClassStatusValue } from '@myk9/core';

// Re-export types for external usage
export type { Trial, TrialClass };

export type ReplicatedReadStatus = 'idle' | 'loading' | 'ready' | 'error';

// Extend Trial interface with sync metadata
export interface SyncableTrial extends Trial {
  _version: number;
  _lastModified: Date;
  _lastModifiedBy: string;
  _syncStatus: 'synced' | 'pending' | 'error' | 'conflict';
  _localOnly?: boolean | undefined;
}

/** A class as the store holds it: a `TrialClass` minus the entry count (see `SyncableTrialClass`). */
export type StoredTrialClass = Omit<TrialClass, 'entries'>;

/**
 * A class as the store holds it. It carries NO `entries` count: the class row stores none and the
 * store used to fabricate 0 (MYK9-1311). A surface that needs the count builds a `TrialClass` with
 * a real one from the entries it loaded (`toTrialDetailClass`).
 */
export interface SyncableTrialClass extends StoredTrialClass {
  _version: number;
  _lastModified: Date;
  _lastModifiedBy: string;
  _syncStatus: 'synced' | 'pending' | 'error' | 'conflict';
  _localOnly?: boolean | undefined;
}

// Input types for creating/updating trials
export interface TrialInput {
  // Allow id for update scenarios where full Trial object is passed
  id?: string | undefined;
  showId: string;
  showName: string;
  name: string;
  trialDate: string;
  trialNumber: string;
  status: ClassStatusValue;
  eventNumber?: string | undefined;
  type?: string | undefined;
  trialType?: string | undefined;
  plannedStartTime?: string | undefined;
  order?: string | undefined;
  /** Sanctioning body (migration 192), derived from the show's organization via
   *  deriveRegistryId(). Threaded to toSupabaseRow so created/updated trials persist
   *  the right registry instead of the DB default. */
  registryId?: string | undefined;
  /** IANA zone (MYK9-831), from the wizard's show-step picker. Threaded to
   *  toSupabaseRow so an offline-created or add-trials trial persists the
   *  show's zone instead of the DB's 'America/New_York' default. */
  timezone?: string | undefined;
  /** MYK9-1514: false turns the judge's stale-class prompt off; unset means enabled. */
  autoCompleteStaleClasses?: boolean | undefined;
  /** MYK9-3672: the trial's own entry limit; null clears it. */
  maxTotalEntries?: number | null | undefined;
  // Additional fields from Trial interface for updates
  image?: string | undefined;
  timeStarted?: string | undefined;
  timeEnded?: string | undefined;
  // Classes associated with this trial
  classes?:
    | Array<{
        id: string;
        element: string;
        level: string;
        section: string;
        judgeId: string;
        judgeName?: string | undefined;
        startTime: string;
        status: ClassStatusValue;
        entries: number;
      }>
    | undefined;
}

export interface TrialClassInput {
  element: string;
  level: string;
  section: string;
  judgeId: string;
  judgeName?: string | undefined;
  startTime: string;
  status: ClassStatusValue;
  entries: number;
}

export interface TrialStore {
  // Trials
  trials: SyncableTrial[];
  selectedTrialId: string | null;
  isLoading: boolean;
  error: string | null;
  trialsReadStatus: ReplicatedReadStatus;
  trialsReadError: string | null;
  trialsHasConfirmedSnapshot: boolean;

  // Local-First Trial Actions
  addTrial: (trialData: TrialInput, userId: string) => Promise<SyncableTrial>;
  updateTrial: (
    id: string,
    updates: Partial<TrialInput>,
    userId: string
  ) => Promise<SyncableTrial | null>;
  getTrialById: (id: string) => SyncableTrial | null;
  getTrialsByShow: (showId: string) => SyncableTrial[];

  // Data Management
  setTrials: (trials: SyncableTrial[]) => void;
  loadTrials: () => Promise<void>;

  // Sync Status
  getSyncStatus: (id: string) => 'synced' | 'pending' | 'error' | 'conflict';

  // Legacy methods for compatibility
  addTrialLegacy: (trial: Omit<Trial, 'id'>) => void;
  updateTrialLegacy: (trial: Partial<Trial> & { id: string }) => void;
  removeTrial: (id: string) => void;
  selectTrial: (id: string | null) => void;

  // Trial Classes
  trialClasses: Record<string, SyncableTrialClass[]>; // Maps trialId to its classes
  trialClassesReadStatus: ReplicatedReadStatus;
  trialClassesReadError: string | null;
  trialClassesHasConfirmedSnapshot: boolean;
  addTrialClass: (
    trialId: string,
    trialClassData: TrialClassInput,
    userId: string
  ) => Promise<SyncableTrialClass>;
  updateTrialClass: (
    trialId: string,
    classId: string,
    updates: Partial<TrialClassInput>,
    userId: string
  ) => Promise<SyncableTrialClass | null>;
  getTrialClassesByTrial: (trialId: string) => SyncableTrialClass[];

  // Legacy Trial Class methods
  addTrialClassLegacy: (trialId: string, trialClass: Omit<TrialClass, 'id'>) => void;
  updateTrialClassLegacy: (trialId: string, trialClass: TrialClass) => void;
  removeTrialClass: (trialId: string, classId: string) => void;

  // Data Management (classes)
  loadTrialClasses: () => Promise<void>;

  // Subscription Management (for replicated table sync)
  _unsubscribe: (() => void) | null;
  _unsubscribeClasses: (() => void) | null;
  initializeSubscription: () => void;
  cleanup: () => void;
}
