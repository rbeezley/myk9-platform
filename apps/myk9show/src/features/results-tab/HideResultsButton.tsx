import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';

/**
 * Why Hide results is held back for a released class, or null when it can be pressed. Offline
 * first, then another action in flight. Every class shows results only once posted (MYK9-2709),
 * so hiding always takes them back down; no visibility setting can make it a no-op.
 */
export function hideBlockedReason({
  online,
  busy,
}: {
  online: boolean;
  busy: boolean;
}): string | null {
  if (!online) return 'Needs a connection to hide results.';
  return busy ? 'Wait for the current action to finish.' : null;
}

/** Takes a released class back to unreleased (MYK9-1318). */
export function HideResultsButton({
  className,
  hiding,
  blockedReason,
  onHide,
}: {
  className: string;
  hiding: boolean;
  blockedReason: string | null;
  onHide: () => void;
}) {
  return (
    <AlertDialog>
      <div className="space-y-1 sm:text-right">
        <AlertDialogTrigger asChild>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={hiding || blockedReason !== null}
          >
            Hide results
          </Button>
        </AlertDialogTrigger>
        {blockedReason && <p className="text-xs text-muted-foreground">{blockedReason}</p>}
      </div>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Hide results for {className}?</AlertDialogTitle>
          <AlertDialogDescription>
            Exhibitors and spectators will stop seeing these results. A page someone already has
            open keeps showing them until they restart the app. You can release them again at any
            time.
          </AlertDialogDescription>
          {/* Things can change while the dialog is open (connection, settings, a release). */}
          {blockedReason && <p className="text-sm text-muted-foreground">{blockedReason}</p>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={hiding}>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onHide} disabled={hiding || blockedReason !== null}>
            Hide results
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
