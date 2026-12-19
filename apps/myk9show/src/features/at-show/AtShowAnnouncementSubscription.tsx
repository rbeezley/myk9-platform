import { useEffect, type ReactNode } from 'react';
import { useAnnouncementStore } from '@/store/announcementStore';

/**
 * Registers the current show with the announcement subscription for the ringside `/at-show`
 * surface (J5.4 / R1), and renders nothing of its own.
 *
 * Ringside is mounted outside `UnifiedAppLayout`, so nothing else subscribes the
 * announcement store to this show. The subscription feeds the ringside menu's
 * unread badge and its Announcements item, which opens the Message Center over
 * the screen (MYK9-1508).
 *
 * INTENT (MYK9-1697, owner decision D1, 2026-11-04; narrowed by MYK9-3182, 2026-12-17): there
 * is deliberately no always-on announcements bar. It used to pin a second, inline copy of the
 * feed above every ringside screen, the scoresheet included: 45px of a phone, noise over a calm
 * scoring screen, and it covered the entry list's Up button while the list scrolled.
 * Announcements live in the menu. The one exception the owner approved is `UnreadMessagesStrip`:
 * a single row under the header, only while something is unread, scrolling with the list and
 * never on the scoresheet. Do not pin it and do not add any other bar.
 *
 * Anon ringside-passcode sessions are Supabase anonymous-auth sessions
 * (Postgres role `authenticated`, non-null auth.uid()). Their server-stamped,
 * generation-aware claim admits only announcements for the claimed show;
 * ordinary anonymous sessions remain denied. See
 * atShowAnnouncementReadAuthzContract.test.ts.
 */
export function AtShowAnnouncementSubscription({
  showId,
  children,
}: {
  showId: string | undefined;
  children: ReactNode;
}) {
  const setRingsideShowId = useAnnouncementStore(state => state.setRingsideShowId);

  // The access gate mounts this only for admitted visitors. It hands the show to
  // `useAnnouncementSubscription`, which owns the store's single full-set subscription: two
  // owners replaced each other's shows, and an app-level `subscribe([])` cleared this one for
  // an official with no entries (MYK9-3191).
  useEffect(() => {
    if (!showId) return;
    setRingsideShowId(showId);
    return () => setRingsideShowId(null);
  }, [showId, setRingsideShowId]);

  return <>{children}</>;
}
