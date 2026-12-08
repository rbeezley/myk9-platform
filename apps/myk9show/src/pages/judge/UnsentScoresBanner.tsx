import { Link } from 'react-router-dom';
import { CloudUpload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useUnsentWorkState } from '@/hooks/useUnsentWork';
import { atShowScoresNotSentPath } from '@/features/at-show/scoresNotSent/scoresNotSentPath';

/**
 * The judge home's warning that scores are still on this device (MYK9-2878). It reads the same
 * on-device queue as the Ringside header and links to the existing Scores not sent list; it
 * owns no list of its own. Silent until a read has succeeded and found a score waiting, so an
 * unread queue is never shown as a fact either way.
 */
export function UnsentScoresBanner() {
  const { work, status } = useUnsentWorkState();
  if (status === 'loading' || work.unsentScoreCount === 0) return null;
  const count = work.unsentScoreCount;
  const showId = work.scores.find(s => s.state !== 'superseded' && s.showId)?.showId;
  return (
    <div
      role="status"
      data-testid="judge-unsent-scores"
      className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-warning/50 bg-warning/10 px-5 py-3.5"
    >
      <CloudUpload className="h-4 w-4 shrink-0 text-warning" aria-hidden />
      <p className="min-w-[12rem] flex-1 text-sm font-semibold text-foreground">
        {count === 1
          ? '1 score on this device has not been sent yet.'
          : `${count} scores on this device have not been sent yet.`}
      </p>
      {showId ? (
        <Button asChild variant="outline" size="touch">
          <Link to={atShowScoresNotSentPath(showId)}>See unsent scores</Link>
        </Button>
      ) : null}
    </div>
  );
}
