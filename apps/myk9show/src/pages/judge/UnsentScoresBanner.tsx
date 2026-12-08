import { Link } from 'react-router-dom';
import { CloudUpload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useUnsentWorkState } from '@/hooks/useUnsentWork';
import { atShowScoresNotSentPath } from '@/features/at-show/scoresNotSent/scoresNotSentPath';

interface UnsentScoresBannerProps {
  /** Show names by id, to tell the links apart when scores wait from more than one show. */
  showNames?: ReadonlyMap<string, string | undefined>;
  /**
   * A show the judge is assigned to. Every show's Scores not sent list also holds the scores the
   * device cannot place in a show (`isScoreForShow`), so when ALL waiting scores are unplaced
   * this show's list is a way to them that needs no live show.
   */
  fallbackShowId?: string | undefined;
}

/**
 * The judge home's warning that scores are still on this device (MYK9-2878). It reads the same
 * on-device queue as the Ringside header and links to the existing Scores not sent list; it
 * owns no list of its own. One link per show that has a score waiting, so no score is left
 * without a way to it. A score the device cannot place in a show is on every show's list, so it
 * needs no link of its own while a placed score has one; when none is placed, the link goes to the
 * judge's assigned show's list. One list across shows is MYK9-2888. Silent until a read has succeeded and found a score waiting, so an
 * unread queue is never shown as a fact either way.
 */
export function UnsentScoresBanner({ showNames, fallbackShowId }: UnsentScoresBannerProps) {
  const { work, status } = useUnsentWorkState();
  if (status === 'loading' || work.unsentScoreCount === 0) return null;
  const count = work.unsentScoreCount;

  const countByShow = new Map<string, number>();
  for (const score of work.scores) {
    if (score.state === 'superseded') continue;
    if (score.showId) countByShow.set(score.showId, (countByShow.get(score.showId) ?? 0) + 1);
  }
  const shows = [...countByShow.entries()];
  const placedElsewhere = shows.length === 0 && fallbackShowId ? fallbackShowId : undefined;
  const several = shows.length > 1;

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
      <div className="flex flex-wrap gap-2">
        {shows.map(([showId, n]) => (
          <Button key={showId} asChild variant="outline" size="touch">
            <Link to={atShowScoresNotSentPath(showId)}>
              {several
                ? `See unsent scores: ${showNames?.get(showId) ?? 'a show'} (${n})`
                : 'See unsent scores'}
            </Link>
          </Button>
        ))}
        {placedElsewhere && (
          <Button asChild variant="outline" size="touch">
            <Link to={atShowScoresNotSentPath(placedElsewhere)}>See unsent scores</Link>
          </Button>
        )}
      </div>
    </div>
  );
}
