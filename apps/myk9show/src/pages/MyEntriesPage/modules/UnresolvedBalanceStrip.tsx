/**
 * A finished show with fees still unpaid: who owes, and to settle it with the club.
 *
 * @module MyEntriesPage/modules/UnresolvedBalanceStrip
 */

import { formatDogEntriesSubject } from './myShowHeaderFormat';

export function UnresolvedBalanceStrip({ dueDogNames }: { dueDogNames: string[] }) {
  return (
    <div className="myk9-entries-strip border-warning/20 bg-warning/10 text-warning">
      <div className="min-w-0">
        <p className="myk9-entries-strip-head">
          {formatDogEntriesSubject(dueDogNames)} {dueDogNames.length > 1 ? 'have' : 'has'} an
          outstanding balance
        </p>
        <p className="myk9-entries-strip-body">
          Please contact the club to settle this outstanding balance.
        </p>
      </div>
    </div>
  );
}
