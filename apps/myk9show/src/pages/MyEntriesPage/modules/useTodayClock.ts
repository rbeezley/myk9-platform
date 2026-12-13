import { useEffect, useState } from 'react';

/** Often enough that a trial-day rollover shows within minutes, rarely enough to be free. */
export const TODAY_CLOCK_TICK_MS = 5 * 60_000;

/**
 * A clock for "what is today" on My Shows (MYK9-2988). `useEntryCloseNow` only ticks at
 * entry-close deadlines, so a page left open overnight kept yesterday's day. This one re-reads
 * the time on a slow tick and whenever the tab comes back into view or the page is restored,
 * which is when a returning exhibitor needs it to be right.
 */
export function useTodayClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setNow(new Date());
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    const timer = window.setInterval(refresh, TODAY_CLOCK_TICK_MS);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, []);
  return now;
}
