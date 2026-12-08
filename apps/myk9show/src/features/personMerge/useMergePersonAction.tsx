/**
 * The person page's merge actions (MYK9-2884, MYK9-2886). Offered to site admins only (owner
 * decision D1):
 * - on a live record that is not their own, "Merge with another person…";
 * - on a record retired by a merge that is not undone yet, "Undo merge…". Arriving from the
 *   merge's result toast (router state `undoMerge`) opens that sheet straight away.
 * The server refuses the rest anyway, so the menu never offers what would be refused.
 */
import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import type { PageExtraAction } from '@/features/actions/pageEditTarget';
import { MergePersonSheet } from './MergePersonSheet';
import { UndoMergeSheet } from './UndoMergeSheet';
import { useLiveMergeOf } from './useUndoMerge';
import type { LiveMerge } from './useUndoMerge';

interface MergePersonActionInput {
  personId: string;
  personName: string;
  isSiteAdmin: boolean;
  isRemoved: boolean;
  isCurrentUser: boolean;
}

export function useMergePersonAction({
  personId,
  personName,
  isSiteAdmin,
  isRemoved,
  isCurrentUser,
}: MergePersonActionInput) {
  const [open, setOpen] = useState(false);
  // null until the admin opens or closes it: arriving from the result toast opens it.
  const [undoChoice, setUndoChoice] = useState<boolean | null>(null);
  // The merge just undone. Undoing ends the merge and brings the record back, which would drop
  // the sheet before the admin has read what to fix by hand; this keeps it up until closed.
  const [undoneMerge, setUndoneMerge] = useState<LiveMerge | null>(null);
  const location = useLocation();
  const offered = isSiteAdmin && !isRemoved;
  const liveMerge = useLiveMergeOf(personId, isSiteAdmin && isRemoved).data ?? null;
  const askedToUndo = (location.state as { undoMerge?: boolean } | null)?.undoMerge === true;
  const undoOpen = undoneMerge !== null || (undoChoice ?? (askedToUndo && liveMerge !== null));
  const undoMerge = undoneMerge ?? liveMerge;

  const actions: PageExtraAction[] = offered
    ? [
        {
          id: 'merge',
          label: 'Merge with another person…',
          icon: 'merge',
          disabledReason: isCurrentUser
            ? 'Another site admin must merge your own record'
            : undefined,
          run: () => setOpen(true),
        },
      ]
    : liveMerge
      ? [{ id: 'undo-merge', label: 'Undo merge…', icon: 'merge', run: () => setUndoChoice(true) }]
      : [];

  const undoSheet = undoMerge ? (
    <UndoMergeSheet
      open={undoOpen}
      onOpenChange={next => {
        setUndoChoice(next);
        if (!next) setUndoneMerge(null);
      }}
      onUndone={() => setUndoneMerge(undoMerge)}
      merge={undoMerge}
      personName={personName}
    />
  ) : null;

  const sheet =
    offered || undoSheet ? (
      <>
        {offered && <MergePersonSheet open={open} onOpenChange={setOpen} personId={personId} />}
        {undoSheet}
      </>
    ) : null;

  // A merged record comes back through undo only (the ordinary Restore would leave it pointing
  // at the kept record).
  return { actions, sheet, isMergedAway: liveMerge !== null };
}
