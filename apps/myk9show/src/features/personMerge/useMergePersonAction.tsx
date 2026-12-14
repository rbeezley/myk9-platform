/**
 * The person page's merge actions (MYK9-2884, MYK9-2886). Offered to site admins only (owner
 * decision D1):
 * - on a live record that is not their own, "Merge with another person…";
 * - on a record retired by a merge that is not undone yet, "Undo merge…". Arriving from the
 *   merge's result toast (router state `undoMerge`) opens that sheet straight away;
 * - on a live record whose merge was undone lately, the list of what the undo left to check.
 * The server refuses the rest anyway, so the menu never offers what would be refused.
 */
import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import type { PageExtraAction } from '@/features/actions/pageEditTarget';
import { MergePersonSheet } from './MergePersonSheet';
import { UndoMergeSheet } from './UndoMergeSheet';
import { UndoReportCard } from './UndoReportCard';
import { useLiveMergeOf } from './useUndoMerge';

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
  const location = useLocation();
  const offered = isSiteAdmin && !isRemoved;
  const mergeQuery = useLiveMergeOf(personId, isSiteAdmin && isRemoved);
  const liveMerge = mergeQuery.data ?? null;
  const askedToUndo = (location.state as { undoMerge?: boolean } | null)?.undoMerge === true;
  const undoOpen = undoChoice ?? (askedToUndo && liveMerge !== null);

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

  const sheet = offered ? (
    <MergePersonSheet open={open} onOpenChange={setOpen} personId={personId} />
  ) : liveMerge ? (
    <UndoMergeSheet
      open={undoOpen}
      onOpenChange={setUndoChoice}
      merge={liveMerge}
      personName={personName}
    />
  ) : null;

  // What an undo left to check by hand, read from the merge's stored report (see the card).
  const report = offered ? <UndoReportCard personId={personId} personName={personName} /> : null;

  // A merged record comes back through undo only (the ordinary Restore would leave it pointing
  // at the kept record).
  return {
    actions,
    sheet,
    report,
    isMergedAway: liveMerge !== null,
    /** The person banner's props: names the kept person and offers Undo merge (MYK9-3050). */
    banner: {
      mergedInto: liveMerge,
      // Until the lookup answers, the banner stays blank rather than flash "removed".
      mergeChecking: isSiteAdmin && isRemoved && mergeQuery.isPending,
      onUndoMerge: liveMerge ? () => setUndoChoice(true) : undefined,
    },
  };
}
