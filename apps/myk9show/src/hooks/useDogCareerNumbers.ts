/**
 * The dog header's three career numbers (MYK9-3363). Each is null until its read has answered,
 * so an unknown is never shown as zero. Definitions: docs/plan-dog-page-redesign.md, Phase 4.
 */
import { useEntriesByDogQuery } from '@/hooks/queries/useEntriesDatabase';
import { useExhibitorResults } from '@/hooks/queries/useExhibitorResults';
import { onlyReleasedResults } from '@/hooks/queries/releasedExhibitorResults';
import { useQualifyingManualResultsQuery } from '@/hooks/queries/useManualResultsDatabase';
import { useAchievements } from '@/hooks/queries/useAchievementsDatabase';
import {
  getEntryStatusKind,
  isOpenWaitlistOfferEntry,
  isRemovedStatus,
} from '@/services/entryDisplay/entryDisplaySelectors';
import type { DogActivityEntry } from '@/features/_shared/dogActivity';
import type { Achievement } from '@/types/achievement';

interface DogCareerNumbers {
  qualifyingRuns: number | null;
  titlesEarned: number | null;
  showsEntered: number | null;
  /** The recorded titles, oldest first. */
  recordedTitles: Achievement[];
}

/** An entry that stands: not deleted, taken out or turned down, and not still waiting for a spot. */
function isEntered(entry: DogActivityEntry): boolean {
  const kind = getEntryStatusKind(entry.entry_status);
  return (
    !entry.deleted_at &&
    !isRemovedStatus(kind) &&
    kind !== 'waitlist' &&
    !isOpenWaitlistOfferEntry(entry.entry_status)
  );
}

export function useDogCareerNumbers(dogId: string): DogCareerNumbers {
  // The tabs that list results keep them fresh; the header shares their cache.
  const platform = useExhibitorResults(dogId, { refreshWhileOpen: false });
  const manual = useQualifyingManualResultsQuery(dogId);
  const achievements = useAchievements(dogId);
  const entries = useEntriesByDogQuery(dogId);

  const qualifyingRuns =
    platform.data && manual.data
      ? onlyReleasedResults(platform.data).filter(
          r => r.dogId === dogId && r.resultStatus === 'qualified'
        ).length + manual.data.length
      : null;

  // Only a verified read may count shows: offline, a show that never synced is missing.
  const showsEntered = entries.data?.verified
    ? new Set(
        entries.data.rows
          .map(row => row as unknown as DogActivityEntry)
          .filter(isEntered)
          .map(row => row.show_id ?? row.show?.id)
          .filter(Boolean)
      ).size
    : null;

  const recordedTitles = [...(achievements.data ?? [])].sort((a, b) =>
    (a.date_earned ?? '').localeCompare(b.date_earned ?? '')
  );

  return {
    qualifyingRuns,
    titlesEarned: achievements.data ? recordedTitles.length : null,
    showsEntered,
    recordedTitles,
  };
}
