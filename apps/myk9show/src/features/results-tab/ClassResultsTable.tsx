import { Link } from 'react-router-dom';
import { UNRESOLVED_TIE_LABEL, isUnresolvedTie } from '@myk9/core';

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

// Under 34rem (a phone) each dog's row stacks and labels its own numbers, because seven columns
// side by side scroll sideways there and hide Time, Faults and Fix (MYK9-3552). Line one is the
// place, armband and dog (the dog drops below a long place label); line two the result, time, faults and Fix. Changing `display` can drop
// the native table semantics, so the roles are spelled out.
const STACK_BLOCK = 'max-lg:[@container(width<34rem)]:block';
// The full-width `after` item is the line break between the two lines.
const STACK_ROW =
  "max-lg:[@container(width<34rem)]:flex max-lg:[@container(width<34rem)]:flex-wrap max-lg:[@container(width<34rem)]:items-center max-lg:[@container(width<34rem)]:py-1 max-lg:[@container(width<34rem)]:after:order-1 max-lg:[@container(width<34rem)]:after:basis-full max-lg:[@container(width<34rem)]:after:content-['']";
const STACK_CELL =
  'max-lg:[@container(width<34rem)]:block max-lg:[@container(width<34rem)]:min-w-0 max-lg:[@container(width<34rem)]:p-1 max-lg:[@container(width<34rem)]:[overflow-wrap:anywhere]';
const STACK_SECOND_LINE = `${STACK_CELL} max-lg:[@container(width<34rem)]:order-2`;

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
    <div className="overflow-x-auto rounded-lg border [container-type:inline-size]">
      <Table role="table" className={STACK_BLOCK}>
        <TableHeader role="rowgroup" className="max-lg:[@container(width<34rem)]:sr-only">
          <TableRow role="row">
            <TableHead role="columnheader">Place</TableHead>
            <TableHead role="columnheader">Armband</TableHead>
            <TableHead role="columnheader">Dog · Handler</TableHead>
            <TableHead role="columnheader">Result</TableHead>
            <TableHead role="columnheader">Time</TableHead>
            <TableHead role="columnheader">Faults</TableHead>
            <TableHead role="columnheader">
              <span className="sr-only">Fix</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody role="rowgroup" className={STACK_BLOCK}>
          {row.entries.map(entry => (
            <TableRow role="row" key={entry.entryId} className={STACK_ROW}>
              <TableCell
                role="cell"
                className={`${STACK_CELL} max-lg:[@container(width<34rem)]:before:content-['Place_']`}
              >
                {isUnresolvedTie(entry.placementTie)
                  ? UNRESOLVED_TIE_LABEL
                  : (entry.placement ?? '—')}
              </TableCell>
              <TableCell role="cell" className={STACK_CELL}>
                <ArmbandBadge armband={entry.armband} className="h-6 min-w-6 text-xs" />
              </TableCell>
              <TableCell
                role="cell"
                className={`${STACK_CELL} max-lg:[@container(width<34rem)]:flex-[1_1_6rem] max-lg:[@container(width<12rem)]:!basis-full`}
              >
                <span className="font-medium">{entry.dogName}</span>
                {entry.handlerName && (
                  <span className="text-muted-foreground"> · {entry.handlerName}</span>
                )}
              </TableCell>
              <TableCell role="cell" className={STACK_SECOND_LINE}>
                {entry.resultLabel}
              </TableCell>
              <TableCell
                role="cell"
                className={`font-mono ${STACK_SECOND_LINE} max-lg:[@container(width<34rem)]:before:content-['Time_']`}
              >
                {entry.timeLabel || '—'}
              </TableCell>
              <TableCell
                role="cell"
                className={`${STACK_SECOND_LINE} max-lg:[@container(width<34rem)]:before:content-['Faults_']`}
              >
                {entry.faults ?? '—'}
              </TableCell>
              <TableCell
                role="cell"
                className={`${STACK_SECOND_LINE} max-lg:[@container(width<34rem)]:ml-auto`}
              >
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
