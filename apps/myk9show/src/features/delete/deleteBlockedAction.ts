import type { DeleteBlockedAction } from './DeleteObjectDialogView';
import { getShowEditHref } from '@/components/shows/showEditRoutes';
import type { DeleteObjectKind, DeletePreview, DeleteTarget } from './deleteTypes';

/** Where a blocked delete points: the Edit show panel (Status: Cancelled), or Withdraw / Pull on the entries page. */
export function blockedActionFor(
  kind: DeleteObjectKind,
  targets: readonly DeleteTarget[],
  preview?: DeletePreview
): DeleteBlockedAction | undefined {
  const first = targets[0];
  if (!first || targets.length !== 1) return undefined;
  if (kind === 'show') {
    // Already cancelled: the Cancel link would be a loop. The refund note carries on.
    if (first.context?.showStatus === 'cancelled') return undefined;
    // Closed: its status is locked on the Edit panel (MYK9-2430), so Cancel is not a path.
    if (first.context?.showStatus === 'completed') return undefined;
    // Cancel is the Status select (Cancelled) on the Edit show panel's Basic Info tab.
    // `?edit=true` opens that panel on Basic Info; the Managing tab's "Mark cancelled"
    // only appears after selecting a row, so it is not a one-click target.
    return { to: getShowEditHref(first.id) };
  }
  const showId = first.context?.showId;
  if (kind === 'entry' && showId) {
    return {
      to: `/shows/${encodeURIComponent(showId)}/entries?queue=all&entry=${encodeURIComponent(first.id)}`,
    };
  }
  // A scored entry blocks for good (MYK9-3544), so there is nowhere to send them.
  if ((kind === 'trial' || kind === 'class') && showId && !preview?.scored) {
    return { to: `/shows/${showId}/entries` };
  }
  return undefined;
}
