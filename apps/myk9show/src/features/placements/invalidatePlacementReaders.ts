import type { QueryClient } from '@tanstack/react-query';

import { queryKeys } from '@/lib/queryClient';

/**
 * A change to the placements this laptop shows is not a replica change, so every cached reader of
 * them is told: the show's entries, the report data and the printed-sheet rows (each caches
 * for minutes on its own).
 */
export function invalidatePlacementReaders(queryClient: QueryClient, showId: string): void {
  void queryClient.invalidateQueries({ queryKey: queryKeys.showEntries(showId) });
  void queryClient.invalidateQueries({ queryKey: ['reports', showId] });
  void queryClient.invalidateQueries({ queryKey: queryKeys.printedSheetEntries(showId) });
}
