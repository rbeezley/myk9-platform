import { createContext, useContext } from 'react';

/**
 * MYK9-3368: true when the show is full and its wait list still takes entries. The page that owns
 * the show provides it; every Enter action and "Entries open" status reads it from here, so the
 * eight styles share one wording. The default states nothing.
 */
export const ShowWaitlistContext = createContext(false);

export const WAITLIST_CTA_LABEL = 'Join the wait list';
export const WAITLIST_STATUS_LABEL = 'Full: wait list open';

export function useShowWaitlist(): boolean {
  return useContext(ShowWaitlistContext);
}

/** The Enter action's label: the style's own, or the wait list's when the show is full. */
export function useEntryCtaLabel(label: string): string {
  return useShowWaitlist() ? WAITLIST_CTA_LABEL : label;
}

/** An "open for entry" status: the style's own, or the full-show one. */
export function useOpenStatusLabel(label: string): string {
  return useShowWaitlist() ? WAITLIST_STATUS_LABEL : label;
}
