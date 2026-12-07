import { useEffect } from 'react';
import {
  SHOW_EDIT_FOCUS_TARGETS,
  type ShowEditFocus,
  type ShowEditTab,
} from '@/components/shows/showEditRoutes';

/** The tab each focus target lives on; the scroll waits until the panel shows that tab. */
const FOCUS_TAB: Record<ShowEditFocus, ShowEditTab> = {
  'entry-dates': 'basic',
  'own-premium': 'venue',
};

/** About half a second of frames: the panel and its tab mount just after the link lands. */
const MAX_FRAMES = 30;

/**
 * MYK9-2836 / MYK9-2837: once the Edit panel is open on the target's tab, bring that control into
 * view. The panel mounts its content a frame or two after it opens, so this looks again each
 * frame for a short while; `onDone` clears the one-shot request either way.
 */
export function useScrollToEditFocus(
  focus: ShowEditFocus | null,
  activeTab: ShowEditTab,
  onDone: () => void
): void {
  useEffect(() => {
    if (!focus || FOCUS_TAB[focus] !== activeTab) return;
    let frames = 0;
    let handle = 0;
    const look = () => {
      const target = document.getElementById(SHOW_EDIT_FOCUS_TARGETS[focus]);
      if (target) {
        target.scrollIntoView({ block: 'center' });
        if (target.tagName === 'BUTTON') target.focus({ preventScroll: true });
        onDone();
        return;
      }
      frames += 1;
      if (frames >= MAX_FRAMES) {
        onDone();
        return;
      }
      handle = requestAnimationFrame(look);
    };
    handle = requestAnimationFrame(look);
    return () => cancelAnimationFrame(handle);
    // onDone is a state clear; re-running on its identity would restart the search every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, activeTab]);
}
