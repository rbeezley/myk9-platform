import { replicatedShowsTable } from '@/services/replication';
import type { JudgeClass } from '@/pages/judgeStatsUtils';

/**
 * MYK9-2914: a draft show has no ringside, so its classes stay off the judge dashboard (the
 * exhibitor Ringside chooser already drops drafts). Fails open: a show the replica cannot name
 * keeps its classes, so a cold or unreadable store never hides a real assignment.
 */
export async function withoutDraftShows(assignments: JudgeClass[]): Promise<JudgeClass[]> {
  const showIds = [...new Set(assignments.map(a => a.showId).filter(Boolean))];
  const draftIds = new Set<string>();
  await Promise.all(
    showIds.map(async id => {
      try {
        if ((await replicatedShowsTable.getShowById(id))?.status === 'draft') draftIds.add(id);
      } catch {
        // Unreadable: keep the show's classes.
      }
    })
  );
  return draftIds.size === 0 ? assignments : assignments.filter(a => !draftIds.has(a.showId));
}
