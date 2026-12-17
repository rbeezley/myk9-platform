import { OfflineReadyBadge } from '@/features/offline-readiness/OfflineReadyBadge';
import { useSyncNote } from '@/components/shows/ShowDetails/ShowSyncStatus';
import { syncNoteBadgeProps } from './scoresNotSent/scoresNotSentPath';

/**
 * Staff-only readiness action. Rendered in EVERY branch of the page — the
 * moment the device most needs priming is precisely when classes or
 * assignments failed to load, so hiding it behind the happy path would
 * withhold the recovery action when it matters (MYK9-203).
 */
export function AtShowOfflineReadySlot({
  showId,
  isExhibitorOnly,
}: {
  showId: string | undefined;
  isExhibitorOnly: boolean;
}) {
  const note = useSyncNote();
  if (isExhibitorOnly) return null;
  return (
    <div className="mb-1 flex justify-center">
      <OfflineReadyBadge showId={showId} {...syncNoteBadgeProps(showId, note)} />
    </div>
  );
}
