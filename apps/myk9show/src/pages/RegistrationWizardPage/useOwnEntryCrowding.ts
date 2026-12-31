import { useCallback, useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { cartCapacityQueryKey, fetchCartCapacity } from '@/hooks/queries/useCartCapacity';
import type { ClassSelectionData } from '@/types/show-registration-types';
import { findCrowdedLines, type CrowdedLine } from './ownEntryCrowding';

const NO_LINES: CrowdedLine[] = [];

export interface OwnEntryCrowding {
  lines: CrowdedLine[];
  /** Keys of the crowded lines that are wait-list requests (`${dogId}:${classId}`). */
  waitlistLineKeys: ReadonlySet<string>;
  blockedCount: number;
  /** True while the read is needed and not yet in. */
  isLoading: boolean;
  error: string | null;
  /** Re-reads this and the class availability: the review step's "Try again". */
  refetchAll: () => Promise<unknown>;
}

interface OwnEntryCrowdingOptions {
  enabled: boolean;
  /** Read fresh each time the Payment step opens, like the class availability. */
  onPaymentStep: boolean;
  refetchClassAvailability: () => Promise<unknown>;
}

/**
 * MYK9-3891: which of this entry's lines its own other lines crowd out (`ownEntryCrowding.ts`).
 * One line cannot crowd itself, so a single-line entry needs no read and is never held for it.
 * Shares checkout's query, so Pay's fresh read refreshes this too.
 */
export function useOwnEntryCrowding(
  showId: string | undefined,
  classSelections: readonly ClassSelectionData[],
  selectedDogIds: ReadonlySet<string>,
  { enabled, onPaymentStep, refetchClassAvailability }: OwnEntryCrowdingOptions
): OwnEntryCrowding {
  const lineCount = classSelections
    .filter(selection => selectedDogIds.has(selection.dogId))
    .reduce((count, selection) => count + selection.selectedClasses.length, 0);
  const needed = enabled && Boolean(showId) && lineCount > 1;
  const query = useQuery({
    queryKey: cartCapacityQueryKey(showId),
    queryFn: () => fetchCartCapacity(showId!),
    enabled: needed,
  });

  const { refetch } = query;
  useEffect(() => {
    if (needed && onPaymentStep) void refetch();
  }, [needed, onPaymentStep, refetch]);
  const refetchAll = useCallback(() => {
    if (needed) void refetch();
    return refetchClassAvailability();
  }, [needed, refetch, refetchClassAvailability]);

  const lines = useMemo(
    () =>
      needed && query.data
        ? findCrowdedLines(classSelections, selectedDogIds, query.data)
        : NO_LINES,
    [needed, query.data, classSelections, selectedDogIds]
  );

  return useMemo(
    () => ({
      lines,
      waitlistLineKeys: new Set(lines.filter(line => line.waitlist).map(line => line.lineKey)),
      blockedCount: lines.filter(line => !line.waitlist).length,
      isLoading: needed && query.isLoading,
      error: needed ? (query.error?.message ?? null) : null,
      refetchAll,
    }),
    [lines, needed, query.isLoading, query.error, refetchAll]
  );
}
