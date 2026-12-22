/**
 * By dog or By day. By day is the default on a day the exhibitor runs; a choice they made
 * is kept for that show on this device.
 *
 * @module components/shows/tabs/showEntries/useShowEntriesViewChoice
 */

import { useState } from 'react';

export type ShowEntriesView = 'dog' | 'day';

const storageKey = (showId: string) => `myk9.showEntriesView.${showId}`;

function readChoice(showId: string): ShowEntriesView | null {
  try {
    const stored = window.localStorage.getItem(storageKey(showId));
    return stored === 'dog' || stored === 'day' ? stored : null;
  } catch {
    return null;
  }
}

export function useShowEntriesViewChoice(
  showId: string,
  isShowDay: boolean
): readonly [ShowEntriesView, (view: ShowEntriesView) => void] {
  const [chosen, setChosen] = useState<Record<string, ShowEntriesView>>({});
  const view = chosen[showId] ?? readChoice(showId) ?? (isShowDay ? 'day' : 'dog');
  const choose = (next: ShowEntriesView) => {
    setChosen(prev => ({ ...prev, [showId]: next }));
    try {
      window.localStorage.setItem(storageKey(showId), next);
    } catch {
      // Private mode: the choice lasts for this visit.
    }
  };
  return [view, choose] as const;
}
