/**
 * The person page's "Merge with another person…" action and its sheet (MYK9-2884). Offered to
 * site admins only (owner decision D1), on a live record that is not their own: the server
 * refuses the rest anyway, so the menu never offers what would be refused.
 */
import { useState } from 'react';
import type { PageExtraAction } from '@/features/actions/pageEditTarget';
import { MergePersonSheet } from './MergePersonSheet';

interface MergePersonActionInput {
  personId: string;
  isSiteAdmin: boolean;
  isRemoved: boolean;
  isCurrentUser: boolean;
}

export function useMergePersonAction({
  personId,
  isSiteAdmin,
  isRemoved,
  isCurrentUser,
}: MergePersonActionInput) {
  const [open, setOpen] = useState(false);
  const offered = isSiteAdmin && !isRemoved;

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
    : [];

  const sheet = offered ? (
    <MergePersonSheet open={open} onOpenChange={setOpen} personId={personId} />
  ) : null;

  return { actions, sheet };
}
