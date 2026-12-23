import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { Show } from '@/types/show-types';
import { isEntryWindowOpen, type EntryWindow } from '@/features/_shared/entryWindowMoment';
import { useEntryOpenBoundaryTick } from '@/hooks/useEntryOpenBoundaryTick';
import { useLandingEntryWindow } from './entryWindowContext';

/**
 * MYK9-3368: which classes of a public show are full, and whether a wait list takes them.
 *
 * The one client source for these states. It reads `get_public_show_fullness`, which answers with
 * booleans from the same functions the server admits entries with. A class with no entry here is
 * "not stated": a failed or pending read says nothing, never "open" or "full".
 */

export type PublicClassState = 'full' | 'waitlist';

export interface PublicShowFullness {
  /** Full classes only, by class id. */
  classes: ReadonlyMap<string, PublicClassState>;
  /** The show's total entry limit is reached, or every class that still takes entries is full. */
  showFull: boolean;
  /** A full show whose wait list takes at least one class. */
  showWaitlist: boolean;
}

export interface PublicFullnessRow {
  class_id: string;
  full: boolean;
  waitlist_open: boolean;
  show_full: boolean;
}

const NOTHING_FULL: PublicShowFullness = {
  classes: new Map(),
  showFull: false,
  showWaitlist: false,
};

export function summarizeFullness(rows: readonly PublicFullnessRow[]): PublicShowFullness {
  const classes = new Map<string, PublicClassState>(
    rows.filter(row => row.full).map(row => [row.class_id, row.waitlist_open ? 'waitlist' : 'full'])
  );
  const showFull = rows.length > 0 && (rows.some(row => row.show_full) || rows.every(r => r.full));
  return { classes, showFull, showWaitlist: showFull && rows.some(row => row.waitlist_open) };
}

async function fetchPublicShowFullness(showId: string): Promise<PublicShowFullness> {
  // Cast until the generated types are refreshed after the migration is pushed.
  const rpc = supabase.rpc.bind(supabase) as unknown as (
    name: 'get_public_show_fullness',
    args: { p_show_id: string }
  ) => PromiseLike<{ data: PublicFullnessRow[] | null; error: { message: string } | null }>;
  const { data, error } = await rpc('get_public_show_fullness', { p_show_id: showId });
  if (error) throw new Error(error.message);
  return summarizeFullness(data ?? []);
}

/** Nothing is stated outside the online entry window: "full" only matters to someone who could enter. */
export function usePublicShowFullness(
  show: Show | null | undefined,
  /** The page that owns the show passes the window it resolved (MYK9-2686). */
  ownedWindow?: EntryWindow
): PublicShowFullness {
  const resolved = useLandingEntryWindow(show);
  const entryWindow = ownedWindow ?? resolved;
  // Re-renders at the opening and closing moments, so a page left open follows the window.
  useEntryOpenBoundaryTick(show?.entryOpenDate, show?.entryCloseDate, entryWindow.timeZone, {
    entryOpenTime: show?.entryOpenTime,
    entryCloseTime: show?.entryCloseTime,
  });
  const taking = show?.onlineEntriesEnabled !== false && isEntryWindowOpen(entryWindow, new Date());
  const showId = show?.id ?? '';
  const query = useQuery({
    queryKey: ['public-show-fullness', showId],
    queryFn: () => fetchPublicShowFullness(showId),
    enabled: Boolean(showId) && taking,
    staleTime: 60_000,
    retry: false,
  });
  return taking && query.data ? query.data : NOTHING_FULL;
}
