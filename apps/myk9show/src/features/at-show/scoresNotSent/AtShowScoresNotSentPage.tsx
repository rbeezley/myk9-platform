/**
 * Scores not sent (MYK9-2011, owner decision 6): the one list of every score on this phone
 * that has not reached the server, waiting or refused. Reached from the count in the header
 * and on each class card. It replaces the refusal toasts as the place a refused score lives.
 *
 * Offline-first: every row is read from this device (IndexedDB), never from the server, so it
 * works with no signal and survives a reload or a new passcode. Each row shows the score
 * itself, so the secretary can key it at the desk from the judge's phone: as safe as paper.
 */
import { useNavigate, useParams } from 'react-router-dom';
import { RingsideUpButton } from '@myk9/ui';
import { useRingsideTrip } from '../menu/useRingsideTrip';
import { atShowScoresNotSentPath } from './scoresNotSentPath';
import { ScoresNotSentList } from './ScoresNotSentList';

export function AtShowScoresNotSentPage() {
  const { showId } = useParams<{ showId: string }>();
  const navigate = useNavigate();
  const back = useRingsideTrip(
    atShowScoresNotSentPath(showId ?? ''),
    `/at-show/${encodeURIComponent(showId ?? '')}`
  );

  return (
    <main className="ringside-root mx-auto max-w-2xl px-4 py-4">
      <div className="mb-4 flex items-center gap-2">
        <RingsideUpButton
          label={back.label}
          onClick={() => navigate(back.to, { state: back.state })}
        />
      </div>
      <ScoresNotSentList scope={showId} />
    </main>
  );
}

export default AtShowScoresNotSentPage;
