import { armbandAccessibleName } from '@/utils/armbandUtils';

import { runQueuePreview, type SecretaryCockpitClassEntry } from './cockpitClassEntries';

/**
 * The dog in the ring, as a few words on the laptop's one-line next step (MYK9-2968): the amber
 * in-ring dot, the armband and the name. Nothing when nobody is in the ring: the entries right
 * below show who runs next, so the line stays one line.
 */
export function InRingInline({
  entries,
  unread = false,
}: {
  entries: readonly SecretaryCockpitClassEntry[];
  unread?: boolean;
}) {
  if (unread) return null;
  const { inRing } = runQueuePreview(entries);
  if (!inRing) return null;
  const spoken = [armbandAccessibleName(inRing.armband) ?? 'Armband not assigned', inRing.dogName]
    .filter(Boolean)
    .join(', ');
  return (
    <span className="flex min-w-0 items-center gap-1.5" data-testid="in-ring-inline">
      <span
        aria-hidden="true"
        className="h-2 w-2 shrink-0 rounded-full bg-[color:var(--at-show-in-ring)]"
      />
      <span aria-hidden="true" className="truncate">
        In ring <span className="font-semibold tabular-nums">{inRing.armband}</span>{' '}
        <span className="font-semibold">{inRing.dogName}</span>
      </span>
      <span className="sr-only">In ring: {spoken}</span>
    </span>
  );
}
