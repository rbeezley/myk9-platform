/**
 * Type definitions for the entry store.
 *
 * Contains all interfaces, type aliases, and the store state shape
 * used by `useEntryStore` and its consumers throughout the app.
 */

import type { CheckInStatus } from '@myk9/core';
// EntryStatus is defined in entry-lifecycle.ts and re-exported here so consumers
// can import from either path without breaking changes.
import type { EntryStatus } from '@/types/entry-lifecycle';
export type { EntryStatus };

export interface StatusHistoryEntry {
  status: EntryStatus;
  timestamp: string; // ISO string for persistence
  userId: string;
  reason?: string | undefined;
}

export interface RegistrationData {
  submittedAt: string; // ISO string
  handler: string;
  handlerId?: string | undefined;
  entryFee: number;
  paymentStatus: 'pending' | 'paid' | 'refunded';
  specialRequests?: string | undefined;
  armband?: string | undefined;
  runOrder?: number | undefined;
  // Additional registration fields
  jumpHeight?: string | undefined;
  preferredJudge?: string | undefined;
  moveUpRequested?: boolean | undefined;
}

export interface CompetitionData {
  startTime?: string | undefined; // ISO string
  endTime?: string | undefined; // ISO string
  score?: string | undefined;
  time?: string | undefined;
  placement?: string | undefined;
  qualified?: boolean | undefined;
  qualification?: string | undefined; // The specific qualification status (Qualified, Not Qualified, Absent, Excused, etc.)
  qualificationReason?: string | undefined; // Reason for NQ, Excused, or Withdrawn
  faults?: number | undefined; // Added to support fault tracking
  judgeNotes?: string | undefined;
  recordedBy: string; // Judge/steward who recorded result
  recordedAt: string; // ISO string
}

export interface ShowEntry {
  // Identity
  id: string;
  showId: string;
  classId: string;
  dogId: string;
  /**
   * The dog's call name as the replicated entry carries it
   * (`dog_call_name` on the entries replication view), so a screen can name
   * the dog offline without a second lookup. Read-only: never written back.
   */
  dogCallName?: string | undefined;

  // Current state
  status: EntryStatus;
  /**
   * The source row had NO lifecycle status (SQL NULL), so `status` above is a stand-in, not a
   * stated Pending. The running line leaves such a dog runnable, as the server does (MYK9-2391).
   */
  lifecycleMissing?: true | undefined;

  // Show-day check-in status (separate from lifecycle status)
  checkInStatus?: CheckInStatus | undefined;
  /**
   * The server holds this entry for its dog's registration number (MYK9-1162): it is listed but has
   * no place in line until the number arrives (MYK9-2772). The server decides, never the device.
   */
  awaitingRegistrationNumber?: true | undefined;
  /**
   * The server says this dog is done in its class (MYK9-2786): scored, or a recorded absent,
   * excused or disqualified result. It never says which outcome, so it is present
   * while the result itself is still withheld. The server decides, never the device.
   */
  isFinished?: true | undefined;

  // Registration phase data
  registrationData: RegistrationData;

  // Competition phase data (only populated when status >= 'competing')
  competitionData?: CompetitionData | undefined;

  // Audit trail
  statusHistory: StatusHistoryEntry[];

  // Registration reference
  registrationId?: string | undefined;

  // Soft-delete marker, carried through from the replicated entry so
  // consumers (e.g. cascading-delete previews) can tell a live entry from a
  // tombstone without a second lookup.
  deletedAt?: string | null | undefined;
  deleted_at?: string | null | undefined;

  // Metadata
  createdAt: string; // ISO string
  updatedAt: string; // ISO string
}

// Extend ShowEntry with sync metadata
export interface SyncableShowEntry extends ShowEntry {
  _version: number;
  _lastModified: Date;
  _lastModifiedBy: string;
  _syncStatus: 'synced' | 'pending' | 'error' | 'conflict';
  _localOnly?: boolean | undefined;
}

// Input types for creating/updating entries
export interface ShowEntryInput {
  showId: string;
  classId: string;
  dogId: string;
  registrationData: RegistrationData;
  competitionData?: CompetitionData | undefined;
  /** MYK9-3666: staff chose to enter this dog although the class is full. */
  overEntryLimit?: boolean | undefined;
  /** MYK9-3666: staff chose the waitlist for this dog in a full class. */
  joinWaitlist?: boolean | undefined;
}

export interface EntryStoreState {
  entries: SyncableShowEntry[];
  isLoading: boolean;
  error: string | null;

  // Subscription management
  _unsubscribe: (() => void) | null;
  initializeSubscription: () => void;
  cleanup: () => void;

  // Local-First Entry Actions
  createEntry: (entryData: ShowEntryInput, userId: string) => Promise<SyncableShowEntry>;
  updateEntry: (
    entryId: string,
    updates: Partial<ShowEntryInput>,
    userId: string
  ) => Promise<SyncableShowEntry | null>;
  updateRegistration: (
    entryId: string,
    updates: Partial<RegistrationData>,
    userId: string
  ) => Promise<SyncableShowEntry | null>;
  updateStatus: (
    entryId: string,
    status: EntryStatus,
    userId: string,
    reason?: string
  ) => Promise<SyncableShowEntry | null>;
  updateCheckInStatus: (
    entryId: string,
    checkInStatus: CheckInStatus,
    userId: string
  ) => Promise<SyncableShowEntry | null>;

  // Competition phase methods
  recordResult: (entryId: string, result: CompetitionData) => Promise<SyncableShowEntry | null>;
  updateResult: (
    entryId: string,
    updates: Partial<CompetitionData>,
    userId: string
  ) => Promise<SyncableShowEntry | null>;

  // Bulk operations
  createMultipleEntries: (
    entries: ShowEntryInput[],
    userId: string,
    initialStatus?: EntryStatus,
    registrationId?: string
  ) => Promise<SyncableShowEntry[]>;
  updateEntriesStatus: (
    entryIds: string[],
    status: EntryStatus,
    userId: string,
    reason?: string
  ) => Promise<void>;

  // Query methods
  getEntry: (entryId: string) => SyncableShowEntry | undefined;
  getEntriesByClass: (classId: string) => SyncableShowEntry[];
  getEntriesByShow: (showId: string) => SyncableShowEntry[];
  getEntriesByStatus: (status: EntryStatus) => SyncableShowEntry[];
  getEntriesByDog: (dogId: string) => SyncableShowEntry[];
  getCompetitionResults: (classId: string) => SyncableShowEntry[];
  getRegistrations: (showId: string) => SyncableShowEntry[];

  // Data Management
  setEntries: (entries: SyncableShowEntry[]) => void;
  loadEntries: () => Promise<void>;

  // Sync Status
  getSyncStatus: (id: string) => 'synced' | 'pending' | 'error' | 'conflict';

  // Legacy methods for compatibility
  createEntryLegacy: (
    data: Omit<ShowEntry, 'id' | 'status' | 'statusHistory' | 'createdAt' | 'updatedAt'>
  ) => string;
  updateRegistrationLegacy: (entryId: string, updates: Partial<RegistrationData>) => void;
  updateStatusLegacy: (
    entryId: string,
    status: EntryStatus,
    userId: string,
    reason?: string
  ) => void;
  recordResultLegacy: (entryId: string, result: CompetitionData) => void;
  updateResultLegacy: (entryId: string, updates: Partial<CompetitionData>) => void;

  // Statistics
  getStatsForShow: (showId: string) => {
    totalEntries: number;
    byStatus: Record<EntryStatus, number>;
    totalRevenue: number;
    completionRate: number;
  };

  // Data management
  clearAllEntries: () => void;
  importEntries: (entries: SyncableShowEntry[]) => void;
}
