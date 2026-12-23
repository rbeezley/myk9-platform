/**
 * MYK9-2399: what a caller often means by "my entry is missing" that the entries section cannot
 * show: a place still on a waitlist. A summary only, like the rest of the person summary.
 */
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useNow } from '@/hooks/useNow';
import { getEntryManagementHref } from '@/features/entry-operations/entryAttentionRoutes';
import {
  getOfferDisplayState,
  trialDayLabel,
} from '@/pages/MyEntriesPage/modules/waitlistOfferState';
import { SummarySection } from './SummarySection';
import { WAITLIST_CAP, describeWaitlistPlace, usePersonWaitlist } from './usePersonWaitlist';

const MUTED = 'text-muted-foreground';
const PREVIEW = 5;

interface PersonWaitlistProps {
  personId: string;
  /** The summary's dog list; undefined until it loads. */
  dogIds: readonly string[] | undefined;
  /** A failed dog list: this section starts from it, so it shows that failure. */
  dogsError: unknown;
  onRetryDogs: () => void;
}

export function PersonWaitlist({ personId, dogIds, dogsError, onRetryDogs }: PersonWaitlistProps) {
  const places = usePersonWaitlist(personId, dogIds);
  const blocked = !!dogsError;
  const total = places.data?.length ?? 0;
  // As on My Shows: a clock turns a passed claim-by time into "being checked", and a checked
  // offer is read again until the server says where it stands.
  const now = new Date(useNow(30_000));
  const anyChecking = (places.data ?? []).some(
    place => getOfferDisplayState(place, now) === 'checking'
  );
  const { refetch } = places;
  useEffect(() => {
    if (!anyChecking) return;
    const retry = window.setTimeout(() => void refetch(), 30_000);
    return () => window.clearTimeout(retry);
  }, [anyChecking, refetch]);

  return (
    <SummarySection
      title="Waitlist places"
      isPending={places.isPending && !blocked}
      error={places.error ?? (blocked ? dogsError : null)}
      onRetry={() => void (blocked ? onRetryDogs() : places.refetch())}
    >
      {places.data && total === 0 && (
        <p className={`text-sm ${MUTED}`}>Not waiting on any class.</p>
      )}
      {places.data && total > 0 && (
        <ul className="space-y-1 text-sm">
          {places.data.slice(0, PREVIEW).map(place => (
            <li key={place.id} className="flex flex-wrap items-baseline justify-between gap-2">
              <span>
                {place.dogName} · {place.className}
                <span className={MUTED}>
                  {' '}
                  · {place.showName}
                  {trialDayLabel(place) && ` · ${trialDayLabel(place)}`} ·{' '}
                </span>
                {describeWaitlistPlace(place, now)}
              </span>
              {place.showId && (
                <Link
                  to={getEntryManagementHref({ showId: place.showId, tab: 'waitlist' })}
                  className="text-primary hover:underline"
                >
                  Open waitlist
                </Link>
              )}
            </li>
          ))}
          {total > PREVIEW && (
            <li className={MUTED}>
              {total >= WAITLIST_CAP
                ? `and more: the first ${WAITLIST_CAP} places were read`
                : `and ${total - PREVIEW} more places`}
            </li>
          )}
        </ul>
      )}
    </SummarySection>
  );
}
