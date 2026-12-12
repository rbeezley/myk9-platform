import { useEffect, useState } from 'react';

/**
 * How long after the app shell mounts the launcher fetches its dog roster on its own. The roster
 * is the heaviest read the shell makes (every dog, their registrations and owners, server first),
 * and the shell mounts on every page, so a cold secretary device used to download it alongside the
 * show's own entries (MYK9-2975). It now waits for the first open, or for the first minute to pass,
 * whichever comes first; once wanted it stays wanted.
 */
export const LAUNCHER_ROSTER_PREFETCH_MS = 60_000;

export function useRosterWanted(open: boolean): boolean {
  const [timerElapsed, setTimerElapsed] = useState(false);
  const [opened, setOpened] = useState(open);

  if (open && !opened) setOpened(true);

  useEffect(() => {
    const timer = setTimeout(() => setTimerElapsed(true), LAUNCHER_ROSTER_PREFETCH_MS);
    return () => clearTimeout(timer);
  }, []);

  return open || opened || timerElapsed;
}
