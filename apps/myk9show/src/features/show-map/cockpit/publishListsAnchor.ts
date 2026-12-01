import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * MYK9-2643: the one anchor for "what is still needed before you publish" on Show Desk. The
 * in-window Ready for show day checklist and the out-of-window section both carry it, and only
 * one of them renders at a time, so About's pointer lands on whichever is showing.
 */
export const PUBLISH_LISTS_ANCHOR = 'before-you-can-publish';

/** A router link to `#anchor` is a pushState, not fragment navigation, so scroll on our own. */
export function useScrollToPublishLists(): void {
  const { hash, key } = useLocation();
  const targeted = hash === `#${PUBLISH_LISTS_ANCHOR}`;
  useEffect(() => {
    if (!targeted) return;
    document.getElementById(PUBLISH_LISTS_ANCHOR)?.scrollIntoView({ block: 'start' });
  }, [targeted, key]);
}
