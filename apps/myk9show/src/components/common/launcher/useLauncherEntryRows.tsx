import { useMemo, startTransition } from 'react';
import { useNavigate } from 'react-router-dom';
import { ClipboardList } from 'lucide-react';
import { useShowManageScope } from '@/hooks/useShowManageScope';
import { useSecretaryShowEntriesQuery } from '@/hooks/queries/useEntriesDatabase';
import type { SecretaryEntry } from '@/services/database/entries/secretaryTypes';
import { entryDogName } from '@/hooks/entryDisplayNames';
import { getEntryManagementHref } from '@/features/entry-operations/entryAttentionRoutes';
import { rankLauncherRows } from '@/features/command-menu/launcherModel';
import type { LauncherRowData } from './launcherTypes';

/** Entry results a typed search lists at most, so the dog's own profile result keeps its place. */
export const MAX_ENTRY_RESULTS = 3;

/** The id prefix that marks a launcher row as one of this show's entries. */
export const ENTRY_ROW_PREFIX = 'launcher-entry-';

/**
 * "Willow · armband 200 · Container Novice A". `withTrial` adds the trial ("Trial 2", else its
 * date) for the one case the rest cannot tell apart: the same class entered in two trials.
 */
export function entryRowLabel(entry: SecretaryEntry, withTrial = false): string {
  const trial = entry.trial?.trial_number
    ? `Trial ${entry.trial.trial_number}`
    : (entry.trial?.trial_date ?? null);
  return [
    entryDogName(entry),
    entry.armband ? `armband ${entry.armband}` : null,
    entry.class?.name || null,
    withTrial ? trial : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Entries in the open show that match the typed text (MYK9-2876). Staff only: the same
 * show-wide entry read Entry Forms uses, from the replica, so it works offline. Each row is a
 * deep link to Entry Forms that opens that entry's own form; Entry Forms stays the owner of entry lists.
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

  const { data } = useSecretaryShowEntriesQuery(showId ?? '', enabled);

  return useMemo(() => {
    if (!enabled || !showId || !data) return [];
    const rows: LauncherRowData[] = [];
    const labelCount = new Map<string, number>();
    for (const entry of data) {
      const plain = entryRowLabel(entry);
      labelCount.set(plain, (labelCount.get(plain) ?? 0) + 1);
    }
    for (const entry of data) {
      const label = entryRowLabel(entry, (labelCount.get(entryRowLabel(entry)) ?? 0) > 1);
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
            navigate(getEntryManagementHref({ showId, entryId: entry.id }));
            onOpenChange(false);
          }),
      };
      rows.push(row);
    }
    // Rank every match first, then cut: an exact name must not lose its place to earlier loose
    // ones, nor to longer names that merely start with it ("Willow" and "Willowbrook").
    const term = search.trim().toLowerCase();
    const exact = (row: LauncherRowData) =>
      Number(row.label.toLowerCase().split(' · ')[0] === term);
    const ranked = rankLauncherRows(rows, search, Number.POSITIVE_INFINITY).sort(
      (a, b) => exact(b) - exact(a)
    );
    const shown = ranked.slice(0, MAX_ENTRY_RESULTS);
    if (ranked.length <= MAX_ENTRY_RESULTS) return shown;
    // The rest stay reachable: one row into Entry Forms with the search applied.
    const text = search.trim();
    return [
      ...shown,
      {
        id: `${ENTRY_ROW_PREFIX}more`,
        kind: 'data',
        label: `${text} · see all ${ranked.length} entries`,
        keywords: [],
        icon: <ClipboardList className="h-4 w-4" aria-hidden="true" />,
        description: 'Open in Entry Forms',
        select: () =>
          startTransition(() => {
            navigate(getEntryManagementHref({ showId, search: text }));
            onOpenChange(false);
          }),
      },
    ];
  }, [data, enabled, navigate, onOpenChange, search, showId]);
}
