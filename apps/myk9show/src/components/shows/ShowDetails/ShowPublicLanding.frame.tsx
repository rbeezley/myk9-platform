import { useEffect } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuthContext } from '@/hooks/useAuthContext';
import { cn } from '@/lib/utils';

/** Opens the page at the top: a show opened from the Find Shows list must not inherit its scroll. */
export function useScrollToTopOnShow(showId: string, enabled = true): void {
  useEffect(() => {
    if (!enabled) return;
    if (typeof window.scrollTo !== 'function') return;
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    } catch {
      // jsdom and a few embedded webviews implement scrollTo as a throwing stub.
    }
  }, [showId, enabled]);
}

/**
 * The one way back to Find Shows, kept quiet so the page still feels like the club's.
 *
 * MYK9-3493: a signed-out visitor has no app shell to clear the fixed header, so this bar, the
 * first thing on their page, does it; without that it and "Volunteer at this show" sit under it.
 * Signed in, `main` already pads by the header.
 */
export function AllShowsBar() {
  const { user } = useAuthContext();
  return (
    <nav
      aria-label="Show page"
      className={cn('mx-auto w-full max-w-5xl px-4', !user && 'pt-[var(--app-header-height,3rem)]')}
    >
      <Link
        to="/shows"
        className="inline-flex min-h-11 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        All shows
      </Link>
    </nav>
  );
}

/** A note that stops applying once entries have closed. Read at render, with no timer. */
export function untilClosed<T>(closesAt: Date | null | undefined, note: T): T | null {
  return closesAt && Date.now() >= closesAt.getTime() ? null : note;
}
