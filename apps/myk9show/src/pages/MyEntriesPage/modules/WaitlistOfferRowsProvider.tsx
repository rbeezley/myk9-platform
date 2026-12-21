/**
 * Provides the open wait-list offers to My Shows' class rows (see `waitlistOfferContext`).
 *
 * @module MyEntriesPage/modules/WaitlistOfferRowsProvider
 */

import React from 'react';
import type { WaitListEntry } from '@/types/waitlist-types';
import type { WaitlistActions } from './useWaitlistActions';
import { offersByPromotedEntry, WaitlistOfferRowsContext } from './waitlistOfferContext';

export function WaitlistOfferRowsProvider({
  entries,
  actions,
  children,
}: {
  entries: readonly WaitListEntry[];
  actions: WaitlistActions;
  children: React.ReactNode;
}) {
  const offersByEntryId = React.useMemo(
    () => offersByPromotedEntry(entries, actions.now),
    [entries, actions.now]
  );
  const value = React.useMemo(() => ({ offersByEntryId, actions }), [offersByEntryId, actions]);
  return (
    <WaitlistOfferRowsContext.Provider value={value}>{children}</WaitlistOfferRowsContext.Provider>
  );
}
