import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';

import { replicatedClassesTable, replicatedEntriesTable } from '@/services/replication';
import {
  getClassesWithCapacity,
  type ClassWithCapacity,
} from '@/services/database/day-of-operations';
import { buildMoveUpTargets } from './buildMoveUpTargets';
import type { ShowMapMoveUpTarget } from './ShowMapMoveUpDialog';
import type { BuildShowMapTreeInput } from './showMapTypes';

export type MoveUpCapacityState = 'loading' | 'ready' | 'unavailable';

/**
 * Change-class targets for the Overview / Show Desk dialog (MYK9-1265), with
 * capacity as an advisory flag (MYK9-920). Seat counts
 * come from the replication-backed `getClassesWithCapacity`, read only while
 * the dialog is open. Capacity is advisory: `capacityState` lets the dialog say
 * so while it loads or when the read failed, and `moveUpShowMapEntry` refuses a
 * full class on write either way.
 */
export function useMoveUpTargets(
  showId: string,
  classes: BuildShowMapTreeInput['classes'],
  currentClassId: string | undefined,
  enteredClassIds: ReadonlySet<string>
): {
  targets: ShowMapMoveUpTarget[];
  capacityState: MoveUpCapacityState;
  /** Data is from an earlier read because the latest refresh failed. */
  capacityIsStale: boolean;
} {
  const { data, isError, refetch } = useQuery({
    queryKey: ['show-map', 'move-up-capacity', showId, currentClassId],
    enabled: Boolean(currentClassId),
    staleTime: 0,
    gcTime: 0,
    // Replica-only read: the default 'online' mode parks an offline device at
    // fetchStatus 'paused' with no data, which would offer full classes on show day.
    networkMode: 'always',
    queryFn: async () => {
      const result = await getClassesWithCapacity(showId);
      if (result.error) throw result.error;
      return result.data ?? [];
    },
  });

  // Refresh from the replica itself, not from query-key invalidation: entry
  // mutations and realtime sync write the entries/classes replicas but do not
  // reliably invalidate any key this hook could name. While the dialog is open,
  // any change to either table re-reads capacity, so a freed seat appears.
  const isOpen = Boolean(currentClassId);
  useEffect(() => {
    if (!isOpen) return;
    const refresh = () => void refetch();
    const stops = [
      replicatedEntriesTable.subscribe(refresh, { emitCurrent: false }),
      replicatedClassesTable.subscribe(refresh, { emitCurrent: false }),
    ];
    return () => stops.forEach(stop => stop());
  }, [isOpen, refetch]);

  const targets = useMemo(() => {
    // A change into ANOTHER trial needs a spot in that trial too; one inside the trial keeps its
    // spot (MYK9-3672).
    const currentTrialId = classes.find(cls => cls.id === currentClassId)?.trialId;
    const spotsFor = (cls: ClassWithCapacity) =>
      cls.trial_id === currentTrialId
        ? cls.available_spots
        : Math.min(cls.available_spots, cls.trial_available_spots ?? cls.available_spots);
    const spots = data ? new Map(data.map(cls => [cls.id, spotsFor(cls)])) : undefined;
    return buildMoveUpTargets(classes, currentClassId, enteredClassIds, spots);
  }, [classes, currentClassId, enteredClassIds, data]);

  // From query status, explicitly: a failed refetch keeps the old data but is
  // still 'unavailable', never 'ready'.
  const capacityState: MoveUpCapacityState = isError ? 'unavailable' : data ? 'ready' : 'loading';
  return { targets, capacityState, capacityIsStale: isError && data !== undefined };
}
