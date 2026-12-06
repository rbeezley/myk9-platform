/**
 * Pure helper functions for the entry store.
 *
 * Handles conversion between `ReplicatedEntry` (persistence layer) and
 * `SyncableShowEntry` (store layer), plus ID generation utilities.
 */

import { isCheckInStatus, type CheckInStatus } from '@myk9/core';
import type { ReplicatedEntry } from '@/services/replication';
import type { EntryStatus, SyncableShowEntry } from './entry-store-types';
import { dbSecondsToInputFormat } from '@/utils/scoringMappings';
import { hasHeldFlag, isFinishedEntry } from '../../../../supabase/functions/_shared/runOrder';

export const generateEntryId = () =>
  `entry-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

/**
 * Convert ReplicatedEntry from replicated table to SyncableShowEntry for store
 */
export function replicatedToEntry(replicated: ReplicatedEntry): SyncableShowEntry {
  const status = (replicated.entryStatus as EntryStatus) || 'draft';
  const timestamp =
    replicated.submittedAt ||
    replicated.updated_at ||
    replicated._lastModified?.toISOString() ||
    new Date().toISOString();
  const checkIn = replicated.checkInStatus ?? replicated.check_in_status;
  const resultStatus = replicated.resultStatus ?? replicated.result_status;
  const hasReleasedResult =
    (replicated.isScored ?? replicated.is_scored) === true &&
    !!resultStatus &&
    resultStatus !== 'pending';
  const competitionData = hasReleasedResult
    ? {
        ...(replicated.searchTimeSeconds != null
          ? { time: dbSecondsToInputFormat(replicated.searchTimeSeconds) }
          : {}),
        ...(replicated.finalPlacement != null
          ? { placement: String(replicated.finalPlacement) }
          : {}),
        qualified: resultStatus === 'qualified',
        ...(replicated.totalFaults != null ? { faults: replicated.totalFaults } : {}),
        recordedBy: '',
        recordedAt: replicated.scoringCompletedAt ?? timestamp,
      }
    : undefined;

  return {
    id: replicated.id,
    showId: replicated.showId || '',
    classId: replicated.classId || '',
    dogId: replicated.dogId || '',
    dogCallName: replicated.dogCallName ?? replicated.dog_call_name,
    deletedAt: replicated.deletedAt ?? replicated.deleted_at,
    deleted_at: replicated.deletedAt ?? replicated.deleted_at,
    status,
    // 'draft' above is a stand-in for a NULL status, not a stated Pending (MYK9-2391).
    ...(replicated.entryStatus ? {} : { lifecycleMissing: true as const }),
    // The show-day axis (in-ring / pulled / completed) lives on its own column;
    // dropping it here made every exhibitor row read "waiting" (MYK9-992).
    ...(checkIn && isCheckInStatus(checkIn) ? { checkInStatus: checkIn } : {}),
    // The run queue reads the held flag as Ringside's replicated queue does (MYK9-2772).
    ...(hasHeldFlag(replicated) ? { awaitingRegistrationNumber: true as const } : {}),
    // The server's finished verdict, readable while the result is withheld (MYK9-2786).
    // The one finished test, so a released absent result keeps the dog out as the flag did.
    ...(isFinishedEntry(replicated) ? { isFinished: true as const } : {}),
    ...(competitionData ? { competitionData } : {}),
    registrationData: {
      submittedAt: replicated.submittedAt || new Date().toISOString(),
      handler: replicated.handler || '',
      handlerId: replicated.handlerId,
      entryFee: replicated.entryFee || 0,
      paymentStatus: (replicated.paymentStatus as 'pending' | 'paid' | 'refunded') || 'pending',
      specialRequests: replicated.specialRequests ?? undefined,
      armband: replicated.armband,
      runOrder: replicated.runOrder,
      jumpHeight: replicated.jumpHeight,
      preferredJudge: replicated.preferredJudge,
      moveUpRequested: replicated.moveUpRequested,
    },
    statusHistory: [
      {
        status,
        timestamp,
        userId: replicated._lastModifiedBy || 'system',
        reason: 'Entry loaded from replicated state',
      },
    ],
    createdAt: replicated.submittedAt || new Date().toISOString(),
    updatedAt: replicated._lastModified?.toISOString() || new Date().toISOString(),
    _version: replicated._version || 1,
    _lastModified: replicated._lastModified || new Date(),
    _lastModifiedBy: replicated._lastModifiedBy || 'system',
    _syncStatus: replicated._syncStatus || 'synced',
    _localOnly: replicated._localOnly,
  };
}

/**
 * Merge ReplicatedEntry with existing SyncableShowEntry, preserving local-only fields
 */
export function mergeEntryData(
  replicated: ReplicatedEntry,
  existing: SyncableShowEntry | undefined
): SyncableShowEntry {
  const base = replicatedToEntry(replicated);
  if (!existing) return base;

  // Preserve local-only fields that aren't in the replicated table
  return {
    ...base,
    statusHistory: existing.statusHistory || base.statusHistory,
    competitionData: existing.competitionData,
  };
}

/**
 * Compute show-level statistics from a list of entries.
 */
export function computeShowStats(showEntries: SyncableShowEntry[]): {
  totalEntries: number;
  byStatus: Record<EntryStatus, number>;
  totalRevenue: number;
  completionRate: number;
} {
  const byStatus = showEntries.reduce(
    (acc, entry) => {
      acc[entry.status] = (acc[entry.status] || 0) + 1;
      return acc;
    },
    {} as Record<EntryStatus, number>
  );

  const totalRevenue = showEntries
    .filter(entry => entry.registrationData.paymentStatus === 'paid')
    .reduce((sum, entry) => sum + entry.registrationData.entryFee, 0);

  const completedEntries = showEntries.filter(entry => entry.status === 'completed').length;
  const totalPaidEntries = showEntries.filter(
    entry => entry.registrationData.paymentStatus === 'paid'
  ).length;
  const completionRate = totalPaidEntries > 0 ? (completedEntries / totalPaidEntries) * 100 : 0;

  return {
    totalEntries: showEntries.length,
    byStatus,
    totalRevenue,
    completionRate,
  };
}

/**
 * Build a new SyncableShowEntry with sync metadata for a fresh entry.
 */
export function buildNewSyncableEntry(
  entryData: {
    showId: string;
    classId: string;
    dogId: string;
    registrationData: SyncableShowEntry['registrationData'];
    competitionData?: SyncableShowEntry['competitionData'];
  },
  userId: string
): SyncableShowEntry {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  return {
    ...entryData,
    id,
    status: 'draft',
    statusHistory: [
      {
        status: 'draft',
        timestamp: now,
        userId,
        reason: 'Entry created',
      },
    ],
    createdAt: now,
    updatedAt: now,
    _version: 1,
    _lastModified: new Date(),
    _lastModifiedBy: userId,
    _syncStatus: 'pending',
    _localOnly: true,
  };
}

/**
 * Build a batch of new SyncableShowEntry objects.
 */
export function buildBatchEntries(
  entriesData: Array<{
    showId: string;
    classId: string;
    dogId: string;
    registrationData: SyncableShowEntry['registrationData'];
    competitionData?: SyncableShowEntry['competitionData'];
  }>,
  userId: string,
  initialStatus?: EntryStatus,
  registrationId?: string
): SyncableShowEntry[] {
  const status = initialStatus || 'draft';
  const now = new Date().toISOString();
  return entriesData.map(data => {
    const id = crypto.randomUUID();
    return {
      ...data,
      id,
      status,
      registrationId,
      statusHistory: [
        {
          status,
          timestamp: now,
          userId,
          reason: 'Entry created in batch',
        },
      ],
      createdAt: now,
      updatedAt: now,
      _version: 1,
      _lastModified: new Date(),
      _lastModifiedBy: userId,
      _syncStatus: 'pending' as const,
      _localOnly: true,
    };
  });
}

/**
 * Parse a search time string (e.g. "1:30.00", "0:45.5", "90", "90.25") to seconds.
 * Returns undefined for empty/unparseable input.
 */
function parseSearchTimeToSeconds(timeStr: string | undefined): number | undefined {
  if (!timeStr) return undefined;
  const trimmed = timeStr.trim();
  if (!trimmed) return undefined;
  const mmss = trimmed.match(/^(\d{1,2}):([0-5]?\d)(?:\.(\d{1,3}))?$/);
  if (mmss) {
    const minutes = parseInt(mmss[1], 10);
    const seconds = parseInt(mmss[2], 10);
    const frac = mmss[3] ? parseFloat(`0.${mmss[3]}`) : 0;
    return minutes * 60 + seconds + frac;
  }
  const plain = Number(trimmed);
  return Number.isFinite(plain) ? plain : undefined;
}

/**
 * Convert SyncableShowEntry to ReplicatedEntry for storage
 */
export function entryToReplicated(entry: SyncableShowEntry): ReplicatedEntry {
  const base: ReplicatedEntry = {
    id: entry.id,
    showId: entry.showId,
    classId: entry.classId,
    dogId: entry.dogId,
    handlerId: entry.registrationData.handlerId,
    armband: entry.registrationData.armband,
    handler: entry.registrationData.handler,
    entryStatus: entry.status,
    entry_status: entry.status,
    checkInStatus: (entry.checkInStatus as CheckInStatus) ?? 'no-status',
    check_in_status: (entry.checkInStatus as CheckInStatus) ?? 'no-status',
    jumpHeight: entry.registrationData.jumpHeight,
    entryFee: entry.registrationData.entryFee,
    paymentStatus: entry.registrationData.paymentStatus,
    runOrder: entry.registrationData.runOrder,
    moveUpRequested: entry.registrationData.moveUpRequested,
    preferredJudge: entry.registrationData.preferredJudge,
    specialRequests: entry.registrationData.specialRequests,
    submittedAt: entry.registrationData.submittedAt,
    registrationId: entry.registrationId,
    _version: entry._version,
    _lastModified: entry._lastModified,
    _lastModifiedBy: entry._lastModifiedBy,
    _syncStatus: entry._syncStatus,
    _localOnly: entry._localOnly,
  };

  const cd = entry.competitionData;
  if (cd) {
    base.isScored = true;
    base.is_scored = true;
    base.resultStatus = cd.qualified ? 'qualified' : 'nq';
    base.result_status = cd.qualified ? 'qualified' : 'nq';
    const seconds = parseSearchTimeToSeconds(cd.time);
    if (seconds !== undefined) {
      base.searchTimeSeconds = seconds;
      base.search_time_seconds = seconds;
    }
    if (cd.faults !== undefined) {
      base.totalFaults = cd.faults;
      base.total_faults = cd.faults;
    }
    if (cd.placement !== undefined) {
      base.finalPlacement = cd.placement;
      base.final_placement = cd.placement;
    }
    if (cd.judgeNotes !== undefined) {
      base.judgeNotes = cd.judgeNotes;
      base.judge_notes = cd.judgeNotes;
    }
    base.scoringCompletedAt = cd.recordedAt;
    base.scoring_completed_at = cd.recordedAt;
  }

  return base;
}
