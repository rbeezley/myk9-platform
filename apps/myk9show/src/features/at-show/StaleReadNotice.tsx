import { Button } from '@/components/ui/button';

/** A refresh failed but the last good read is still shown: say so, and offer a retry. */
export function StaleReadNotice({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      className="mb-3 flex items-center justify-between gap-3 rounded-md border px-3 py-2"
      role="status"
    >
      <p className="text-sm text-muted-foreground">
        We could not reach myK9Show to refresh this show's dogs. The list saved on this device may
        be out of date.
      </p>
      <Button variant="outline" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

/**
 * This device has no completed sync of the show, so the list may be missing dogs or classes.
 * `onRetry` runs the forced full sync; a page that already shows a Try again (the stale-read
 * notice) leaves it out, so there is one retry on screen, not two (MYK9-2507).
 */
export function PartialReplicaNotice({ onRetry }: { onRetry?: (() => void) | undefined }) {
  return (
    <div
      className="mb-3 flex items-center justify-between gap-3 rounded-md border px-3 py-2"
      role="status"
    >
      <p className="text-sm text-muted-foreground">
        This device hasn't finished getting this show's data, so some dogs or classes may be
        missing.
      </p>
      {onRetry && (
        <Button variant="outline" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

/** Why an exhibitor's own dogs show no check-in control while ownership is still unknown (MYK9-1807). */
export function EntryListNotices({
  partial,
  own,
  onRetry,
}: {
  partial: boolean;
  own: string | null;
  onRetry: () => void;
}) {
  return (
    <>
      {partial && <PartialReplicaNotice onRetry={onRetry} />}
      {own && (
        <p className="mb-3 rounded-md border px-3 py-2 text-sm text-muted-foreground" role="status">
          {own}
        </p>
      )}
    </>
  );
}
