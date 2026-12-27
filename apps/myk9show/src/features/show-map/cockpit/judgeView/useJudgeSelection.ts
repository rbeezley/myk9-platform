/**
 * Ticking classes in the judge view (MYK9-3662). Unlike the trial view's Select classes, a
 * selection may span trials: the only bulk action here is Assign judge, which writes class by
 * class. A tick never reaches a row the secretary cannot see.
 */
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { SELECT_CLASSES } from '@/pages/secretary/selectClassesRoutes';

import { leaveSelectClassesSearch } from '../cockpitRoutes';

export type JudgeSelectionMode =
  { kind: 'assign' } | { kind: 'move'; sourceJudgeId: string | null };

const NONE: ReadonlySet<string> = new Set();

export function useJudgeSelection({
  showId,
  enabled,
  visibleIds,
}: {
  showId: string;
  /** Judge view is on and the viewer manages the show. */
  enabled: boolean;
  /** The rows on screen: in an open group and passing the filter. */
  visibleIds: ReadonlySet<string>;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const linked = searchParams.get('select') === SELECT_CLASSES;
  const [held, setHeld] = useState<{ mode: JudgeSelectionMode | null; ids: ReadonlySet<string> }>({
    mode: null,
    ids: NONE,
  });

  // Reset during render, so no render ever acts on stale ticks.
  if (!enabled && (held.mode !== null || held.ids.size > 0)) setHeld({ mode: null, ids: NONE });
  const kept = [...held.ids].filter(id => visibleIds.has(id));
  if (enabled && kept.length !== held.ids.size) setHeld({ ...held, ids: new Set(kept) });

  const active = enabled && (held.mode !== null || linked);
  const mode: JudgeSelectionMode | null = active ? (held.mode ?? { kind: 'assign' }) : null;
  const picked: ReadonlySet<string> = active ? new Set(kept) : NONE;

  return {
    mode,
    active,
    picked,
    /** Starts a mode with these classes ticked. */
    start: (next: JudgeSelectionMode, ids: readonly string[]) =>
      setHeld({ mode: next, ids: new Set(ids) }),
    toggle: (classId: string) =>
      setHeld(current => {
        const ids = new Set(current.ids);
        if (!ids.delete(classId)) ids.add(classId);
        return { mode: current.mode, ids };
      }),
    cancel: () => {
      setHeld({ mode: null, ids: NONE });
      if (!linked) return;
      setSearchParams(previous => leaveSelectClassesSearch(previous, showId), {
        replace: true,
        preventScrollReset: true,
      });
    },
  };
}

export type JudgeSelection = ReturnType<typeof useJudgeSelection>;
