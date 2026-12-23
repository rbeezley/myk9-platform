import { createContext, useContext } from 'react';

/**
 * MYK9-3368: whether the show is full, and if so whether its waitlist still takes entries. The
 * page that owns the show provides it; every Enter action, "Entries open" status and roster
 * heading reads it from here, so the eight styles share one wording. 'open' states nothing.
 */
export type ShowFullState = 'open' | 'full' | 'waitlist';

export const ShowFullStateContext = createContext<ShowFullState>('open');

export const WAITLIST_CTA_LABEL = 'Join the waitlist';
export const WAITLIST_STATUS_LABEL = 'Full: waitlist open';
/** Says nothing about how long: the server can close the waitlist before entries close. */
export const WAITLIST_SENTENCE = 'You can still join the waitlist.';

export function useShowWaitlist(): boolean {
  return useContext(ShowFullStateContext) === 'waitlist';
}

/** True with or without a waitlist: nothing on the page may read as still filling. */
export function useShowFull(): boolean {
  return useContext(ShowFullStateContext) !== 'open';
}
/** The Enter action's label: the style's own, or the waitlist's when the show is full. */
export function useEntryCtaLabel(label: string): string {
  return useShowWaitlist() ? WAITLIST_CTA_LABEL : label;
}

/** An "open for entry" status: the style's own, or the full-show one. */
export function useOpenStatusLabel(label: string): string {
  return useShowWaitlist() ? WAITLIST_STATUS_LABEL : label;
}
