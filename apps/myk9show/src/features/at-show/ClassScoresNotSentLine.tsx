/**
 * "N scores not sent yet" inside a class's entry list (MYK9-2696). The class card on the class
 * list says this, but the scorer works inside the list, where nothing did. Reads the same
 * on-device queue as the card and the header cloud (`useQueuedScoresByClass`), so it clears the
 * moment the last score for the class uploads. Pinned in the list's sticky banner slot; links to
 * the Scores not sent list rather than reimplementing it.
 */
import { CloudUpload } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useClassScoreQueue } from './useQueuedScoresByClass';
import { queuedScoresLabel, scoresNotSentHref } from './scoresNotSent/scoresNotSentPath';

interface ClassScoresNotSentLineProps {
  showId: string | undefined;
  /** One class, or both halves of a combined A/B list. */
  classIds: readonly (string | undefined)[];
}

export const ClassScoresNotSentLine: React.FC<ClassScoresNotSentLineProps> = ({
  showId,
  classIds,
}) => {
  const { queued, refused } = useClassScoreQueue(showId);
  const total = (byClass: ReadonlyMap<string, number>) =>
    classIds.reduce((sum, id) => sum + (id ? (byClass.get(id) ?? 0) : 0), 0);
  const count = total(queued);
  // A refused score will not send by itself: promise delivery only when none is refused.
  const hasRefused = total(refused) > 0;
  if (count === 0) return null;
  const href = scoresNotSentHref(showId, count);
  const content = (
    <>
      <CloudUpload size={14} className="shrink-0" aria-hidden />
      {hasRefused
        ? `${queuedScoresLabel(count)}, held on this phone. Tap to review`
        : `${queuedScoresLabel(count)}, held on this phone and sent when you are back online`}
    </>
  );
  const className =
    'flex min-h-11 items-center gap-1.5 border-t border-border px-3 text-sm font-medium text-warning';
  return (
    <div role="status" data-testid="class-scores-not-sent-line">
      {href ? (
        <Link to={href} className={`${className} underline`}>
          {content}
        </Link>
      ) : (
        <div className={className}>{content}</div>
      )}
    </div>
  );
};
