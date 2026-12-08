import { useMemo, startTransition } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList } from 'lucide-react';
import { useShowManageScope } from '@/hooks/useShowManageScope';
import { getEntriesForShow } from '@/services/database/entries/secretary';
import type { SecretaryEntry } from '@/services/database/entries/secretaryTypes';
import { entryDogName } from '@/hooks/entryDisplayNames';
import { getEntryManagementHref } from '@/features/entry-operations/entryAttentionRoutes';
import { launcherMatch } from '@/features/command-menu/launcherModel';
import type { LauncherRowData } from './launcherTypes';

/** Entry results a typed search lists at most, so the dog's own profile result keeps its place. */
export const MAX_ENTRY_RESULTS = 3;

/** The id prefix that marks a launcher row as one of this show's entries. */
export const ENTRY_ROW_PREFIX = 'launcher-entry-';

/** "Willow · armband 200 · Container Novice A". */
export function entryRowLabel(entry: SecretaryEntry): string {
  return [
    entryDogName(entry),
    entry.armband ? `armband ${entry.armband}` : null,
    entry.class?.name || null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Entries in the open show that match the typed text (MYK9-2876). Staff only: the same
 * show-wide entry read Entry Forms uses, from the replica, so it works offline. Each row is a
 * deep link to Entry Forms with the search pre-applied; Entry Forms stays the owner of entry lists.
 */
export function useLauncherEntryRows(
  showId: string | undefined,
  search: string,
  onOpenChange: (open: boolean) => void
): LauncherRowData[] {
  const navigate = useNavigate();
  const scope = useShowManageScope(showId);
  const typed = search.trim() !== '';
  const enabled = Boolean(showId) && typed && scope.status === 'resolved' && scope.canOperate;

  const { data } = useQuery({
    queryKey: ['launcher-show-entries', showId],
    enabled,
    staleTime: 30_000,
    queryFn: async () => {
      const { data: rows, error } = await getEntriesForShow(showId ?? '');
      if (error) throw error;
      return (rows ?? []) as SecretaryEntry[];
    },
  });

  return useMemo(() => {
    if (!enabled || !showId || !data) return [];
    const rows: LauncherRowData[] = [];
    for (const entry of data) {
      const label = entryRowLabel(entry);
      const dogName = entryDogName(entry);
      const row: LauncherRowData = {
        id: `${ENTRY_ROW_PREFIX}${entry.id}`,
        kind: 'data',
        label,
        keywords: [entry.dog?.name, entry.dog?.call_name, entry.armband].filter(
          (word): word is string => Boolean(word)
        ),
        icon: <ClipboardList className="h-4 w-4" aria-hidden="true" />,
        description: 'Entry in this show · Open in Entry Forms',
        select: () =>
          startTransition(() => {
            navigate(getEntryManagementHref({ showId, search: dogName }));
            onOpenChange(false);
          }),
      };
      if (launcherMatch(row, search) === null) continue;
      rows.push(row);
      if (rows.length === MAX_ENTRY_RESULTS) break;
    }
    return rows;
  }, [data, enabled, navigate, onOpenChange, search, showId]);
}
