/**
 * Provides the open wait-list offers to My Shows' class rows (see `waitlistOfferContext`).
 *
 * @module MyEntriesPage/modules/WaitlistOfferRowsProvider
 */

import React from 'react';
import type { WaitListEntry } from '@/types/waitlist-types';
import type { WaitlistActions } from './useWaitlistActions';
import { WaitlistOfferRowsContext } from './waitlistOfferContext';

export function WaitlistOfferRowsProvider({
  offersByEntryId,
  actions,
  children,
}: {
  /** `carriedOffers`: the same map the Wait list section and the Waitlist chip read. */
  offersByEntryId: ReadonlyMap<string, WaitListEntry>;
  actions: WaitlistActions;
  children: React.ReactNode;
}) {
  const value = React.useMemo(() => ({ offersByEntryId, actions }), [offersByEntryId, actions]);
  return (
    <WaitlistOfferRowsContext.Provider value={value}>{children}</WaitlistOfferRowsContext.Provider>
  );
}
