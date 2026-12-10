import { supabase } from '@/services/database/supabaseClient';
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

/**
 * Same filter for assignments just read live from PostgREST: the show status
 * comes from the server too, so a stale cached "draft" can't hide a show that
 * has since been published. Fails open when the status can't be read.
 */
export async function withoutLiveDraftShows(assignments: JudgeClass[]): Promise<JudgeClass[]> {
  const showIds = [...new Set(assignments.map(a => a.showId).filter(Boolean))];
  if (showIds.length === 0) return assignments;
  try {
    const { data, error } = await supabase.from('shows').select('id, status').in('id', showIds);
    if (error || !data) return assignments;
    const draftIds = new Set(data.filter(show => show.status === 'draft').map(show => show.id));
    return draftIds.size === 0 ? assignments : assignments.filter(a => !draftIds.has(a.showId));
  } catch {
    return assignments;
  }
}
