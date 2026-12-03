import { Link } from 'react-router-dom';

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
            <TableHead className="hidden sm:table-cell">Faults</TableHead>
            <TableHead>
              <span className="sr-only">Fix</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {row.entries.map(entry => (
            <TableRow key={entry.entryId}>
              <TableCell>{entry.placement ?? '—'}</TableCell>
              <TableCell>
                <ArmbandBadge armband={entry.armband} className="h-6 min-w-6 text-xs" />
              </TableCell>
              <TableCell>
                <span className="font-medium">{entry.dogName}</span>
                {entry.handlerName && (
                  // Under the dog on a phone, so the dog's cell stays narrow and Result and Time fit.
                  <span className="block text-muted-foreground sm:inline">
                    <span aria-hidden="true" className="hidden sm:inline">
                      {' · '}
                    </span>
                    {entry.handlerName}
                  </span>
                )}
              </TableCell>
              <TableCell>
                {entry.resultLabel}
                {/* Faults has no column on a phone, so it rides under the result. */}
                <span className="block text-xs text-muted-foreground sm:hidden">
                  Faults {entry.faults ?? 'None'}
                </span>
              </TableCell>
              <TableCell className="font-mono">{entry.timeLabel || '—'}</TableCell>
              <TableCell className="hidden sm:table-cell">{entry.faults ?? '—'}</TableCell>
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
