import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { Show } from '@/types/show-types';
import { isEntryWindowOpen, type EntryWindow } from '@/features/_shared/entryWindowMoment';
import { useEntryOpenBoundaryTick } from '@/hooks/useEntryOpenBoundaryTick';
import type { EntryPendingReason } from '@/utils/entryStatusUtils';
import { useLandingEntryWindow } from './entryWindowContext';
import type { ShowFullState } from './showWaitlistContext';

/**
 * MYK9-3368: which classes of a public show are full, and whether a waitlist takes them.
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
  /** A full show whose waitlist takes at least one class. */
  showWaitlist: boolean;
}

export interface PublicFullnessRow {
  class_id: string;
  full: boolean;
  waitlist_open: boolean;
  show_full: boolean;
}

const REFRESH_MS = 60_000;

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
    staleTime: REFRESH_MS,
    // A page left open follows seats filling, holds expiring and the waitlist closing.
    refetchInterval: REFRESH_MS,
    refetchOnWindowFocus: true,
    retry: false,
  });
  // After a failed refresh the cached answer is not current, so nothing is stated.
  return taking && !query.isError && query.data ? query.data : NOTHING_FULL;
}

/**
 * The page's full state and the reason it withholds Enter, if any. A full show with no waitlist
 * withholds it like any other reason; one whose waitlist takes entries keeps the action.
 * Asked only of a show that would otherwise offer entry.
 */
export function useLandingFullness(
  show: Show,
  {
    statusReason,
    hasEntryClassInventory,
    entryWindow,
  }: {
    statusReason: EntryPendingReason | undefined;
    hasEntryClassInventory: boolean | null | undefined;
    entryWindow: EntryWindow;
  }
): { fullState: ShowFullState; entryPendingReason: EntryPendingReason | undefined } {
  const offersEntry = !statusReason && hasEntryClassInventory !== false;
  const fullness = usePublicShowFullness(offersEntry ? show : null, entryWindow);
  if (fullness.showWaitlist) return { fullState: 'waitlist', entryPendingReason: statusReason };
  if (fullness.showFull) return { fullState: 'full', entryPendingReason: 'show_full' };
  return { fullState: 'open', entryPendingReason: statusReason };
}

/**
 * Whether a mailed or emailed entry could still be taken: inside the entry window and known not to
 * be full (a waitlist counts). Asked apart from the online switches, which paper does not follow,
 * and false until the answer is in, so a full show never flashes an offer.
 */
export function usePaperEntryRoom(show: Show, entryWindow: EntryWindow, asked: boolean): boolean {
  const inWindow = asked && isEntryWindowOpen(entryWindow, new Date());
  const query = useQuery({
    queryKey: ['public-show-fullness', show.id],
    queryFn: () => fetchPublicShowFullness(show.id),
    enabled: inWindow,
    staleTime: REFRESH_MS,
    refetchInterval: REFRESH_MS,
    refetchOnWindowFocus: true,
    retry: false,
  });
  if (!inWindow || query.isError || !query.data) return false;
  return !query.data.showFull || query.data.showWaitlist;
}
