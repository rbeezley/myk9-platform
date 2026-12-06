import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { unresolvedTieLabel, unresolvedTieRanks } from '@myk9/core';

import { ArmbandBadge } from '@/components/common/ArmbandBadge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useShowManageScope } from '@/hooks/useShowManageScope';
import type { ResultsClassRow } from './buildResultsClassRows';
import { withReturnTo } from '@/features/show-map/cockpit/cockpitRoutes';
import { getFixScoreHref } from './resultsTabRoutes';

/**
 * One class's scores in place order, each with its Fix link (MYK9-1031). Shared by the Results
 * class detail and Show Desk's finished class (MYK9-2693), so the secretary checks the same table
 * on either page.
 */
export function ClassResultsTable({
  showId,
  row,
  returnTo,
}: {
  showId: string;
  row: ResultsClassRow;
  /** Show Desk's address: the paper scoresheet's Back returns there (MYK9-2693). */
  returnTo?: string | undefined;
}) {
  // Only a scope RESOLVED as non-operator falls back to the ringside flow; while it resolves,
  // the paper page's own route guard is the safety net.
  const manageScope = useShowManageScope(showId);
  const canOperate = !(manageScope.status === 'resolved' && !manageScope.canOperate);
  // MYK9-2803: an unresolved ribbon tie shows as a tie until the flip is recorded.
  const tiedFor = useMemo(
    () =>
      unresolvedTieRanks(
        // `tieEntries` holds the whole ranked class, including a dog pulled after it ran.
        row.tieEntries.map(entry => ({
          id: entry.entryId,
          placement: entry.placement,
          placementTie: entry.placementTie,
          faults: entry.faults,
          points: entry.pointsEarned,
          time: entry.timeSeconds,
        }))
      ),
    [row.tieEntries]
  );
  if (row.entries.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">No dogs are expected to run in this class.</p>
    );
  }
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Place</TableHead>
            <TableHead>Armband</TableHead>
            <TableHead>Dog · Handler</TableHead>
            <TableHead>Result</TableHead>
            <TableHead>Time</TableHead>
            <TableHead>Faults</TableHead>
            <TableHead>
              <span className="sr-only">Fix</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {row.entries.map(entry => (
            <TableRow key={entry.entryId}>
              <TableCell>
                {tiedFor.has(entry.entryId)
                  ? unresolvedTieLabel(tiedFor.get(entry.entryId)!)
                  : (entry.placement ?? '—')}
              </TableCell>
              <TableCell>
                <ArmbandBadge armband={entry.armband} className="h-6 min-w-6 text-xs" />
              </TableCell>
              <TableCell>
                <span className="font-medium">{entry.dogName}</span>
                {entry.handlerName && (
                  <span className="text-muted-foreground"> · {entry.handlerName}</span>
                )}
              </TableCell>
              <TableCell>{entry.resultLabel}</TableCell>
              <TableCell className="font-mono">{entry.timeLabel || '—'}</TableCell>
              <TableCell>{entry.faults ?? '—'}</TableCell>
              <TableCell>
                <Link
                  to={
                    canOperate
                      ? withReturnTo(getFixScoreHref(showId, row.id, entry.entryId, true), returnTo)
                      : getFixScoreHref(showId, row.id, entry.entryId, false)
                  }
                  aria-label={`Fix score for ${entry.dogName}`}
                  className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Fix
                </Link>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
