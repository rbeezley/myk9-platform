import { isPulledEntry, type EntryAccountingFields } from '@/features/_shared/entryAccounting';
import { deriveResultReleaseDisplay } from '@/features/result-card';
import type { OwnShowResult } from '@/features/at-show/myAtShowEntryDetails.helpers';
import type { SyncableShowEntry } from '@/store/entry-store-types';
import { dbSecondsToInputFormat } from '@/utils/scoringMappings';
import type { EnrichedShowEntry } from './useShowEntriesForUser';

type ScheduleResult = NonNullable<EnrichedShowEntry['result']>;

/** When the class was posted and when its judge initialled: together they decide "preliminary". */
export interface ClassPostingState {
  resultsReleasedAt: string | null | undefined;
  judgeSignedOffAt: string | null | undefined;
}

/**
 * A staff viewer who can see the whole show reads results from the device
 * rows, which they are entitled to see unmasked.
 */
function fromDeviceRow(
  compData: SyncableShowEntry['competitionData'],
  classState: ClassPostingState
): ScheduleResult | undefined {
  if (!compData) return undefined;
  return {
    qualified: compData.qualified ?? false,
    ...(compData.time != null ? { time: compData.time } : {}),
    // MYK9-263: no placement before posting. It shows from posting, still "preliminary" until
    // the judge initials (MYK9-2709).
    ...(compData.placement && classState.resultsReleasedAt
      ? { placement: parseInt(compData.placement, 10) }
      : {}),
    ...(compData.faults != null ? { faults: compData.faults } : {}),
    isReleased: !!classState.resultsReleasedAt,
    isPreliminary: deriveResultReleaseDisplay({
      resultsReleasedAt: classState.resultsReleasedAt,
      judgeSignedOffAt: classState.judgeSignedOffAt,
      resultStatus: compData.qualified ? 'qualified' : 'nq',
      finalPlacement: null,
    }).isPreliminary,
  };
}

/** Everyone else reads the exhibitor's own masked result, nothing else. */
function fromOwnRead(own: OwnShowResult | undefined): ScheduleResult | undefined {
  const status = own?.resultStatus;
  if (!own?.isScored || !status || status === 'pending') return undefined;
  const time = dbSecondsToInputFormat(own.searchTimeSeconds);
  return {
    qualified: status === 'qualified',
    ...(time ? { time } : {}),
    // Same rule as the device rows: a score-authorized own read is unmasked before posting.
    ...(own.finalPlacement != null && own.resultsReleasedAt
      ? { placement: own.finalPlacement }
      : {}),
    ...(own.totalFaults != null ? { faults: own.totalFaults } : {}),
    isReleased: !!own.resultsReleasedAt,
    isPreliminary: deriveResultReleaseDisplay({
      resultsReleasedAt: own.resultsReleasedAt,
      judgeSignedOffAt: own.judgeSignedOffAt,
      resultStatus: status,
      finalPlacement: null,
    }).isPreliminary,
  };
}

/**
 * The run schedule's result for one entry (MYK9-1115). The device rows (entry
 * store and the replica-backed show read) are unmasked when a staff session
 * synced the show on this device, and sign-out does not clear them, so an
 * exhibitor's result must come from their own masked read
 * (`useMyShowResults`), the source My Entries and the at-show row use.
 */
export function buildScheduleResult(
  canSeeAll: boolean,
  compData: SyncableShowEntry['competitionData'],
  own: OwnShowResult | undefined,
  classState: ClassPostingState,
  entryState: EntryAccountingFields = {}
): ScheduleResult | undefined {
  // A pull outranks a result recorded before it (MYK9-1258).
  if (isPulledEntry(entryState)) return undefined;
  return canSeeAll ? fromDeviceRow(compData, classState) : fromOwnRead(own);
}
