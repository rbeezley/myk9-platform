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
 * "Willow · armband 200 · Container Novice A". `withTrial` adds the trial ("Trial 2 2026-12-12": its number and date) for the one case the rest cannot tell apart: the same class entered in two trials.
 */
export function entryRowLabel(entry: SecretaryEntry, withTrial = false): string {
  const trial = [
    entry.trial?.trial_number ? `Trial ${entry.trial.trial_number}` : null,
    entry.trial?.trial_date ?? null,
  ]
    .filter(Boolean)
    .join(' ');
  return [
    entryDogName(entry),
    entry.armband ? `armband ${entry.armband}` : null,
    entry.class?.name || null,
    withTrial && trial ? trial : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Whether the show's entries were searched. One rule, no guessing at why: 'incomplete' is any
 * typed search by staff whose roster is not loaded (still reading, offline, unreadable, or show
 * access not yet known). It is never "no match" (MYK9-2890, ADR-010: unresolved is unknown).
 */
export type LauncherEntriesStatus = 'idle' | 'incomplete' | 'ready';

export interface LauncherEntryRows {
  rows: LauncherRowData[];
  status: LauncherEntriesStatus;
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
): LauncherEntryRows {
  const navigate = useNavigate();
  const scope = useShowManageScope(showId);
  const typed = search.trim() !== '';
  const enabled = Boolean(showId) && typed && scope.status === 'resolved' && scope.canOperate;
  // Staff whose access is not settled (still resolving, or the show read failed) are not told
  // "no match" for a roster that was never searched; the roster read stays off until it resolves.
  const accessUnsettled =
    Boolean(showId) && typed && scope.status !== 'resolved' && scope.hasOperationalStaffRole;

  const { data } = useSecretaryShowEntriesQuery(showId ?? '', enabled);
  let status: LauncherEntriesStatus = 'idle';
  if (accessUnsettled) status = 'incomplete';
  else if (enabled) status = data ? 'ready' : 'incomplete';

  const rows = useMemo(() => {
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
            navigate(
              getEntryManagementHref({
                showId,
                entryId: entry.id,
              })
            );
            onOpenChange(false);
          }),
      };
      rows.push(row);
    }
    // Rank every match first, then cut: an exact name or armband must not lose its place to
    // earlier loose ones, nor to longer ones that merely start with it ("Willow" and
    // "Willowbrook", armband 20 and 200).
    const term = search.trim().toLowerCase();
    const exact = (row: LauncherRowData) =>
      Number(
        row.label.toLowerCase().split(' · ')[0] === term ||
          row.keywords.some(word => word.toLowerCase() === term)
      );
    const ranked = rankLauncherRows(rows, search, Number.POSITIVE_INFINITY).sort(
      (a, b) => exact(b) - exact(a)
    );
    return ranked.slice(0, MAX_ENTRY_RESULTS);
  }, [data, enabled, navigate, onOpenChange, search, showId]);
  return { rows, status };
}
