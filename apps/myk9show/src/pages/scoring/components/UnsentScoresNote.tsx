import { CloudOff } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  queuedScoresLabel,
  scoresNotSentHref,
} from '@/features/at-show/scoresNotSent/scoresNotSentPath';
import type { ScoringEntry } from '../types';

interface UnsentScoresNoteProps {
  showId: string | undefined;
  unsent: readonly ScoringEntry[];
  /** The server refused one, so it will not send on its own. */
  hasRefused: boolean;
}

/** MYK9-3833: says on the paper scoresheet which saved scores are still only on this device. */
export function UnsentScoresNote({ showId, unsent, hasRefused }: UnsentScoresNoteProps) {
  if (unsent.length === 0) return null;
  const dogs = unsent.map(entry => `${entry.armband} ${entry.callName}`).join(', ');
  const href = scoresNotSentHref(showId, unsent.length);
  return (
    <div
      role="status"
      className="mx-4 mt-2 flex items-center gap-2 rounded-lg border border-warning bg-warning/10 px-3 py-2 text-sm"
    >
      <CloudOff className="h-4 w-4 shrink-0 text-warning" />
      <span>
        {queuedScoresLabel(unsent.length)}: {dogs}. Saved on this device only.
      </span>
      {hasRefused && href && (
        <Link to={href} className="ml-auto shrink-0 underline">
          Review
        </Link>
      )}
    </div>
  );
}
