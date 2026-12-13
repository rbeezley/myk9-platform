import { ArmbandBadge } from '@/components/common/ArmbandBadge';
import { armbandAccessibleName } from '@/utils/armbandUtils';
import { runQueuePreview, type SecretaryCockpitClassEntry } from './cockpitClassEntries';

/**
 * The one dog in the ring (armband tile and call name) and the next few waiting, in run order.
 * The class's counts are not repeated here: the schedule card carries them, and the header does
 * when the card is not listed (MYK9-2141, MYK9-2143).
 */
export function InRingTile({
  entries,
  unread = false,
}: {
  entries: readonly SecretaryCockpitClassEntry[];
  /** The entries have not been read, so there is nobody true to name yet. */
  unread?: boolean;
}) {
  if (unread) return null;
  const { inRing, nextUp } = runQueuePreview(entries);
  return (
    <dl className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm" data-testid="in-ring-tile">
      <dt className="flex items-center gap-1.5 text-muted-foreground">
        <span
          aria-hidden="true"
          className="h-2 w-2 rounded-full bg-[color:var(--at-show-in-ring)]"
        />
        In ring
      </dt>
      <dd className="contents">
        {inRing ? (
          <span className="flex min-w-0 items-center gap-2">
            <span aria-hidden="true" className="flex min-w-0 items-center gap-1.5">
              <ArmbandBadge armband={inRing.armband} plain className="h-7 min-w-7" />
              <span className="min-w-0 truncate font-semibold" title={inRing.dogName}>
                {inRing.dogName}
              </span>
            </span>
            <span className="sr-only">
              {[armbandAccessibleName(inRing.armband) ?? 'Armband not assigned', inRing.dogName]
                .filter(Boolean)
                .join(', ')}
            </span>
          </span>
        ) : (
          <span className="text-muted-foreground">Nobody in the ring</span>
        )}
        {nextUp.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span aria-hidden="true" className="text-xs font-medium text-muted-foreground">
              Next up
            </span>
            <ul aria-label="Next up" className="flex flex-wrap gap-1.5">
              {nextUp.map(entry => (
                <li key={entry.nodeId} title={entry.dogName}>
                  <span aria-hidden="true">
                    <ArmbandBadge armband={entry.armband} plain className="h-7 min-w-7 text-xs" />
                  </span>
                  <span className="sr-only">
                    {[armbandAccessibleName(entry.armband) ?? 'Armband not assigned', entry.dogName]
                      .filter(Boolean)
                      .join(', ')}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </dd>
    </dl>
  );
}
