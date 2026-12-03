import { CheckCircle2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { formatTime } from '@/lib/format/dates';
import type { ResultsClassRow } from './buildResultsClassRows';

/**
 * Who checked the scores and when, with the way to take the check back. Shared by the Results
 * class detail and Show Desk's finished class (MYK9-2693).
 */
export function ResultsVerifiedLine({
  row,
  timeZone,
  currentUserId,
  verifying,
  releasing,
  online,
  onUndo,
}: {
  row: ResultsClassRow;
  timeZone: string;
  /** Auth uid of the signed-in user, so the check can say "you". */
  currentUserId: string | null;
  verifying: boolean;
  releasing: boolean;
  /** Removing the check needs the server. */
  online: boolean;
  onUndo: () => void;
}) {
  const by = row.verifiedBy && row.verifiedBy === currentUserId ? 'you' : 'someone else';
  const at = formatTime(row.verifiedAt, timeZone);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-success/5 px-3 py-2 text-sm">
      <span className="flex items-center gap-2">
        <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
        Scores checked by {by}
        {at ? ` at ${at}` : ''}
      </span>
      <span className="flex flex-wrap items-center gap-2">
        {!online && (
          <span className="text-xs text-muted-foreground">Connect to save the check</span>
        )}
        <Button
          type="button"
          variant="outline"
          size="touch"
          disabled={verifying || releasing || !online}
          onClick={onUndo}
        >
          Undo check
        </Button>
      </span>
    </div>
  );
}
