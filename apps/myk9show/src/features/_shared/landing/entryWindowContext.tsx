import { createContext, useContext, useMemo } from 'react';
import { resolveEntryWindow, type EntryWindow } from '@/features/_shared/entryWindowMoment';
import { getEntryWindowTimezone, type EntryWindowTrial } from '@/utils/entryWindowDate';

/**
 * MYK9-2686: the show's entry window, resolved ONCE by the page that owns the show and handed
 * down, so the countdown, the payment note, the pending copy and the timeline cannot read
 * different zones. No consumer derives a zone from trial rows: the landing's own trial list
 * is empty on a cold visit and rebuilt without zones once classes load.
 */
const EntryWindowContext = createContext<EntryWindow | null>(null);

export const EntryWindowProvider = EntryWindowContext.Provider;

/**
 * The window from the show alone, by the rule `getEntryStatus` uses: the zone stamped on the
 * show, else its own joined trials, else the server's default. Only an owner calls this.
 */
export function showEntryWindow(
  show:
    | {
        entryOpenDate?: string | null | undefined;
        entryOpenTime?: string | null | undefined;
        entryCloseDate?: string | null | undefined;
        entryCloseTime?: string | null | undefined;
        entryWindowTimeZone?: string | null | undefined;
        trials?: readonly EntryWindowTrial[] | null | undefined;
      }
    | null
    | undefined
): EntryWindow {
  return resolveEntryWindow(
    show ?? {},
    show?.entryWindowTimeZone ?? getEntryWindowTimezone(show?.trials)
  );
}

/** The window the owner provided; a landing mounted with no owner resolves it from its show. */
export function useLandingEntryWindow(show: Parameters<typeof showEntryWindow>[0]): EntryWindow {
  const provided = useContext(EntryWindowContext);
  const resolved = useMemo(() => (provided ? null : showEntryWindow(show)), [provided, show]);
  return provided ?? (resolved as EntryWindow);
}
