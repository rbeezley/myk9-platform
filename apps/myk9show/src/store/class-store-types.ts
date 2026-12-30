import { ClassData, EntryData } from '@/components/classes/types/classTypes';
import { GeneratedClass } from '@/types/class-template-types';

// Extend ClassData and EntryData with sync metadata
export interface SyncableClassData extends ClassData {
  _version: number;
  _lastModified: Date;
  _lastModifiedBy: string;
  _syncStatus: 'synced' | 'pending' | 'error' | 'conflict';
  _localOnly?: boolean | undefined;
}

export interface SyncableEntryData extends EntryData {
  _version: number;
  _lastModified: Date;
  _lastModifiedBy: string;
  _syncStatus: 'synced' | 'pending' | 'error' | 'conflict';
  _localOnly?: boolean | undefined;

  /**
   * Authoritative scoring facts carried straight from the replicated row.
   *
   * `EntryData`'s `score` / `time` / `placement` / `status` are a local-only
   * display shape: `replicatedToEntry` blanks the first three, and `entries`
   * has no `status` column, so `status` is always the `'Pending'` fallback.
   * Anything deciding whether an entry has been scored must read these two
   * instead — see MYK9-118.
   */
  isScored?: boolean | undefined;
  resultStatus?: string | undefined;

  /**
   * Lifecycle state, needed to tell "still expected to run" from "pulled".
   * `status` above cannot answer this: `entries` has no `status` column.
   */
  entryStatus?: string | undefined;
  checkInStatus?: string | undefined;

  /** Soft-delete marker; a deleted entry is not outstanding work. */
  deletedAt?: string | null | undefined;
}

// Input types for creating/updating classes
export interface ClassInput {
  trialId: string;
  trial: string;
  trialDate: string;
  trialNumber: string;
  classOrder: string;
  status: 'Scheduled' | 'In Progress' | 'Completed' | 'Cancelled' | 'Upcoming';
  judge: string;
  className?: string | undefined;
  classNumber?: string | undefined;
  element?: string | undefined;
  level?: string | undefined;
  section?: string | undefined;
  entryFee?: number | undefined;
  maxEntries?: number | null | undefined;
  /** null follows the show's "Allow wait lists" (MYK9-1019). */
  allowsWaitlist?: boolean | null | undefined;
  /** MYK9-3294: `classes.ring`; blank or null clears it. */
  ring?: string | null | undefined;
  /** `classes.estimated_duration`: the class's own judging time, seconds a dog (MYK9-3769). */
  estimatedDuration?: number | null | undefined;
  requiresJumpHeight?: boolean | undefined;
  customFields?: Record<string, string> | undefined;
  // Scent work specific fields
  hidesUsed?: string | undefined;
  distractionsUsed?: string | undefined;
  itemsUsed?: string | undefined;
  timeLimit1?: string | undefined;
  timeLimit2?: string | undefined;
  timeLimit3?: string | undefined;
  photoUrl?: string | undefined;
  templateId?: string | undefined;
  endTime?: string | undefined;
}

export interface EntryInput {
  armband: string;
  handler: string;
  dog: string;
  dogId?: string;
  showId?: string;
  status: string;
  score?: string;
  time?: string;
  placement?: string;
  classId: string;
}

export interface ClassStoreState {
  classes: SyncableClassData[];
  entries: SyncableEntryData[];
  selectedClassId: string | null;
  isLoading: boolean;
  error: string | null;

  // Local-First Class Actions
  addClass: (classData: ClassInput) => Promise<SyncableClassData>;
  updateClass: (id: string, updates: Partial<ClassInput>) => Promise<SyncableClassData | null>;
  getClassById: (id: string) => SyncableClassData | null;
  getClassesByTrialId: (trialId: string) => SyncableClassData[];

  // Local-First Entry Actions
  updateEntry: (id: string, updates: Partial<EntryInput>) => Promise<SyncableEntryData | null>;
  getEntryById: (id: string) => SyncableEntryData | null;
  getEntriesByClass: (classId: string) => SyncableEntryData[];

  // Data Management
  setClasses: (classes: SyncableClassData[]) => void;
  setEntries: (entries: SyncableEntryData[]) => void;
  loadClasses: () => Promise<void>;

  // Sync Status
  getSyncStatus: (id: string) => 'synced' | 'pending' | 'error' | 'conflict';

  // Selection
  setSelectedClassId: (id: string) => void;

  // Template methods
  addClassesFromTemplate: (
    trialId: string,
    generatedClasses: GeneratedClass[]
  ) => SyncableClassData[];

  // Legacy methods for compatibility
  addClassLegacy: (data: ClassData) => void;
  updateClassLegacy: (id: string, data: Partial<ClassData>) => void;
  deleteClassLegacy: (id: string) => void;
  addEntryLegacy: (data: EntryData) => void;
  updateEntryLegacy: (id: string, data: Partial<EntryData>) => void;

  // Subscription Management (for replicated table sync)
  _unsubscribeClasses: (() => void) | null;
  _unsubscribeEntries: (() => void) | null;
  initializeSubscription: () => void;
  cleanup: () => void;
}
