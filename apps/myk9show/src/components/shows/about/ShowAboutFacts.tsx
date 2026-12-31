import { ExternalLink, MapPin, Wifi } from 'lucide-react';
import { formatShowTotals, type ShowTotals } from '@/features/_shared/showTotals';
import { Skeleton } from '@/components/ui/skeleton';
import { useShowVenueWifi } from '@/hooks/queries/useShowVenueWifi';
import { formatFee } from '@/utils/format';
import { printableDayOfFee } from '@/features/_shared/dayOfFee';
import { acceptsOnlineEntries } from '@/features/payments/onlineEntryGate';
import { useLandingEntryWindow } from '@/features/_shared/landing/entryWindowContext';
import { entryCloseLabel } from '@/components/shows/overview/quickInfoLabels';
import { buildVenueMapsUrls } from '@/utils/venueMaps';
import type { Show } from '@/types/show-types';
import { DETAILS_LINK, DETAILS_SUBHEADING, DetailsLabel } from './detailsStyles';

/**
 * The show's facts, read-only (MYK9-1683, laid out by MYK9-3253): where it is and what entering
 * costs. Every value is text; changing one is "Edit show", never a second editor here. Each is a
 * divided part of an At a glance column, not a card of its own.
 */
export function ShowAboutWhere({ show }: { show: Show }) {
  const wifi = useShowVenueWifi(show.id);
  const location = show.location?.trim() ?? '';
  const maps = location ? buildVenueMapsUrls(location) : null;
  const network = wifi.data?.venueWifiNetwork?.trim() || null;
  const password = wifi.data?.venueWifiPassword?.trim() || null;
  return (
    <section aria-label="Venue and Wi-Fi" className="space-y-1 p-4">
      <h3 className={DETAILS_SUBHEADING}>Venue &amp; Wi-Fi</h3>
      <p className="flex items-start gap-2 text-sm">
        <MapPin className="mt-0.5 h-4 w-4 flex-none text-muted-foreground" aria-hidden="true" />
        <span>{location || 'No venue set yet.'}</span>
      </p>
      {maps && (
        <a
          href={maps.viewOnMapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={DETAILS_LINK}
        >
          <ExternalLink className="h-4 w-4" aria-hidden="true" />
          View on Google Maps
        </a>
      )}
      <div className="flex items-start gap-2 text-sm">
        <Wifi className="mt-0.5 h-4 w-4 flex-none text-muted-foreground" aria-hidden="true" />
        {wifi.isLoading ? (
          <Skeleton className="h-5 w-40" aria-label="Loading venue Wi-Fi" />
        ) : !wifi.data ? (
          // Errored OR paused offline with nothing cached: not a confirmed "no Wi-Fi".
          <span>Venue Wi-Fi is unavailable right now.</span>
        ) : network ? (
          <span>
            Wi-Fi: {network}
            {password ? ` · password ${password}` : ''}
          </span>
        ) : (
          <span>No Wi-Fi set.</span>
        )}
      </div>
    </section>
  );
}

/** Blank means unset. A fee of 0 is a real (free) fee, so this is not a truthiness check. */
function isBlank(value: string | number | null | undefined): boolean {
  return value === null || value === undefined || String(value).trim() === '';
}

/**
 * The secretary's entries and fees: the count, the close with its time and zone, both prices and
 * how exhibitors may pay. The venue is NOT repeated here (it is in Venue & Wi-Fi). A payment
 * method whose value is not known yet (a partial or stale read) claims nothing.
 */
export function ShowAboutEntries({ show, totals }: { show: Show; totals: ShowTotals | null }) {
  const close = entryCloseLabel(useLandingEntryWindow(show));
  const dayOfFee = printableDayOfFee(show.dayOfShowFee);
  const methods = [
    acceptsOnlineEntries(show) && 'Card',
    show.acceptCheckPayments && 'Check',
    show.acceptCashPayments && 'Cash',
  ].filter((method): method is string => typeof method === 'string');
  return (
    <section aria-label="Entries and fees" className="space-y-1 p-4">
      <h3 className={DETAILS_SUBHEADING}>Entries &amp; fees</h3>
      <p className="text-sm">{totals ? formatShowTotals(totals) : 'Entry count unavailable'}</p>
      <p className="text-sm">{close ? close.sentence : 'No closing date set'}</p>
      <p className="text-sm">
        {isBlank(show.preEntryFee)
          ? 'No entry fee set yet'
          : `Entry fee ${formatFee(show.preEntryFee)}`}
        {dayOfFee !== null && ` · Day of show ${formatFee(dayOfFee)}`}
      </p>
      {methods.length > 0 && (
        <ul aria-label="Payment methods" className="flex flex-wrap gap-1.5 pt-1">
          {methods.map(method => (
            <li key={method}>
              <DetailsLabel>{method}</DetailsLabel>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// The withdrawal policy lives in its own file (MYK9-3253); its consumers keep this import.
export { ShowAboutWithdrawal } from './ShowAboutWithdrawal';
