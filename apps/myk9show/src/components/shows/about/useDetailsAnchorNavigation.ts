import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { SHOW_DESK_TOOL_PARAM } from '@/features/actions/showToolActions';

interface AnchorNavigation {
  /** The hash of the last navigation that was not a tool opening or closing. */
  hash: string;
  /** Changes on each such navigation, so a repeat click on the same `#anchor` acts again. */
  navigationKey: string;
}

interface TrackedNavigation extends AnchorNavigation {
  key: string;
  toolOpen: boolean;
}

/**
 * MYK9-3253: a tool (Access codes) opens over Details as `?tool=…`, and Escape or Back closes it.
 * Those navigations must not count as "went to an anchor": Back restores the hash the page was
 * opened with, and treating that as a fresh link would scroll away from Tools & logs or reopen
 * the withdrawal policy. Only a navigation where no tool is opening or closing moves the anchor.
 */
export function useDetailsAnchorNavigation(): AnchorNavigation {
  const { hash, key, search } = useLocation();
  const toolOpen = new URLSearchParams(search).has(SHOW_DESK_TOOL_PARAM);
  const [tracked, setTracked] = useState<TrackedNavigation>({
    key,
    toolOpen,
    hash,
    navigationKey: key,
  });
  let current = tracked;
  if (tracked.key !== key) {
    const toolChange = toolOpen || tracked.toolOpen;
    current = toolChange
      ? { ...tracked, key, toolOpen }
      : { key, toolOpen, hash, navigationKey: key };
    // Adjusting state while rendering (React's documented pattern), not in an effect.
    setTracked(current);
  }
  return { hash: current.hash, navigationKey: current.navigationKey };
}
