/**
 * MYK9-2017: Show Desk's list of scores a judge's device saved and the server refused. Each dog
 * shows every saved score field and why, so the secretary can key it; "Key it in" opens that
 * dog in the class's paper scoring, and "Done" closes it. A score saved for the dog after the
 * report (the judge's Try again, a correction, the secretary keying it) closes it on its own.
 *
 * INTENT: shown only when there is something to do. Nothing reported is silence, never a card.
 */
import { useMemo, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { getPaperScoringEntryHref } from '@/pages/scoring/scoringRoutes';
import { groupRefusedScores, type RefusedScoreRow } from './refusedScoreRows';
import { useMarkRefusedScoreHandled, useRefusedScores } from './useRefusedScores';

interface RefusedScoresSectionProps {
  showId: string;
  isNationals: boolean;
}

function RefusedScoreItem({ row, showId }: { row: RefusedScoreRow; showId: string }) {
  const markHandled = useMarkRefusedScoreHandled(showId);
  const [busy, setBusy] = useState(false);
  const done = () => {
    setBusy(true);
    markHandled.mutate(row.id, {
      onError: () => toast.error('Could not mark it done. Check your connection and try again.'),
      onSettled: () => setBusy(false),
    });
  };
  return (
    <li data-testid="refused-score-row" className="rounded-lg border bg-background p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="font-semibold text-foreground">{row.dogLabel}</p>
        {row.className && <p className="text-sm text-muted-foreground">{row.className}</p>}
      </div>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-sm">
        {row.scoreRows.map(item => (
          <div key={item.label} className="contents">
            <dt className="text-muted-foreground">{item.label}</dt>
            <dd className="font-medium tabular-nums text-foreground">{item.value}</dd>
          </div>
        ))}
        {row.scoreReason && (
          <div className="contents">
            <dt className="text-muted-foreground">Reason</dt>
            <dd className="text-foreground">{row.scoreReason}</dd>
          </div>
        )}
      </dl>
      {row.why && (
        <p className="mt-2 flex items-start gap-2 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{row.why}</span>
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button asChild size="sm" className="min-h-10 px-4">
          <Link to={getPaperScoringEntryHref(row.classId, row.entryId)}>Key it in</Link>
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-h-10 px-4"
          disabled={busy}
          onClick={done}
        >
          Done
        </Button>
      </div>
    </li>
  );
}

export function RefusedScoresSection({ showId, isNationals }: RefusedScoresSectionProps) {
  const { data, isError, refetch } = useRefusedScores(showId, true);
  const groups = useMemo(
    () => (data ? groupRefusedScores(data, isNationals) : []),
    [data, isNationals]
  );

  // Unread is not "nothing refused": a failed read says so, even over an earlier answer.
  const failed = isError && (
    <p role="status" className="rounded-xl border px-4 py-3 text-sm text-muted-foreground">
      Could not check for scores refused on judges' devices.{' '}
      <button type="button" className="underline" onClick={() => void refetch()}>
        Try again
      </button>
    </p>
  );
  if (groups.length === 0) return failed || null;

  return (
    <section
      aria-labelledby="refused-scores-title"
      className="space-y-3 rounded-xl border border-destructive/40 bg-card px-4 py-4"
    >
      <h2 id="refused-scores-title" className="text-sm font-semibold">
        Scores refused on a judge's device
      </h2>
      {failed}
      {groups.map(group => (
        <div key={group.heading} className="space-y-2">
          <p className="text-sm text-muted-foreground">{group.heading}</p>
          <ul className="space-y-2">
            {group.rows.map(row => (
              <RefusedScoreItem key={row.id} row={row} showId={showId} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
