/**
 * The pulled-entry note on /admin/payouts (MYK9-2538 PR 3), moved out of
 * PayoutLedgerPage.tsx so the page stays under 500 lines.
 *
 * A non-blocking advisory: the club decides each pulled entry's refund (owner
 * decision 6, "Club decides"), so the note names the show and the club and says
 * the decision is waiting on the club. It never asks the site admin to resolve
 * it, and nothing here holds or changes a payout. The link to the show's Pull
 * Management is for reading.
 */

import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import type { LedgerRow } from '@/features/payments/payoutLedger';
import { CLUB_GONE } from '@/features/admin-system-health/refundRequestNames';
import { showLabel } from './PayoutLedgerTable';

function entries(count: number): string {
  return `${count} pulled ${count === 1 ? 'entry' : 'entries'}`;
}

export function RefundDecisionAdvisory({ rows }: { rows: LedgerRow[] }) {
  const unresolvedRows = rows.filter(row => row.unresolvedRefundDecisionCount > 0);
  if (unresolvedRows.length === 0) return null;

  const total = unresolvedRows.reduce((sum, row) => sum + row.unresolvedRefundDecisionCount, 0);

  return (
    <Alert className="border-warning/30 bg-warning/10">
      <AlertTriangle className="h-4 w-4 !text-warning" aria-hidden="true" />
      <AlertDescription className="space-y-2">
        <p>
          {entries(total)} with unresolved refund decisions. The club decides each refund, so these
          are waiting on the club.
        </p>
        <ul className="space-y-1">
          {unresolvedRows.map(row => (
            <li key={row.showId} data-testid="refund-decision-show">
              <span className="font-medium">{showLabel(row)}</span>, {row.clubName ?? CLUB_GONE}:{' '}
              {entries(row.unresolvedRefundDecisionCount)} waiting on the club.{' '}
              {row.showUnavailable ? (
                /* No link for a show we could not read. Entry Management resolves
                   the URL's show through the same reads that failed here, so the
                   page would load with nothing selected. */
                <span className="text-muted-foreground">(show record unavailable)</span>
              ) : (
                <Link
                  className="font-medium text-primary underline underline-offset-4"
                  to={`/shows/${encodeURIComponent(row.showId)}/entries?tab=exceptions&exception=pulls`}
                  aria-label={`Review pulled entries for ${showLabel(row)}`}
                >
                  Review pulled entries
                </Link>
              )}
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}
