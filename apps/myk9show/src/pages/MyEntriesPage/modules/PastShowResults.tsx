/**
 * An opened past show row on My Shows (MYK9-3433 step 6): each dog's result in every class it
 * ran, with its Official or Preliminary tag, or "Not posted yet". A result the exhibitor has
 * not opened keeps its "New result" reveal, so the row never spoils it.
 *
 * @module MyEntriesPage/modules/PastShowResults
 */

import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import type { ResultCardModel } from '@/features/result-card';
import { OwnResultText } from './OwnResultText';
import type { ShowResultRow, ShowResults } from './showResults';

interface PastShowResultsProps {
  results: ShowResults;
  onResultRevealClick: (model: ResultCardModel) => void;
}

function ResultRow({
  row,
  onResultRevealClick,
}: {
  row: ShowResultRow;
  onResultRevealClick: (model: ResultCardModel) => void;
}) {
  const { state } = row;
  return (
    <li
      data-testid="past-result-row"
      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2"
    >
      <div className="min-w-0">
        <p data-testid="past-result-class" className="font-medium text-foreground">
          {row.className}
        </p>
        {row.when && <p className="text-sm text-muted-foreground">{row.when}</p>}
      </div>
      {state.kind === 'unseen' ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onResultRevealClick(state.model)}
          className="min-h-[44px] shrink-0 border-primary text-primary"
          aria-label={`New result: ${row.className}`}
        >
          New result
        </Button>
      ) : state.kind === 'result' ? (
        <OwnResultText text={state.text} official={state.official} />
      ) : (
        <p className="text-sm text-muted-foreground">Not posted yet</p>
      )}
    </li>
  );
}

export function PastShowResults({ results, onResultRevealClick }: PastShowResultsProps) {
  return (
    <div data-testid="past-show-results" className="space-y-3">
      {results.dogs.map(dog => (
        <div key={dog.dogId || dog.dogName} data-testid="past-results-dog">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h4 className="font-semibold text-foreground">{dog.dogName}</h4>
            {dog.dogId && (
              <Link
                to={`/dogs/${dog.dogId}`}
                className="inline-flex min-h-[44px] items-center text-sm font-medium text-primary underline-offset-4 hover:underline"
              >
                {dog.dogName}&rsquo;s record
              </Link>
            )}
          </div>
          <ul className="divide-y divide-border">
            {dog.rows.map(row => (
              <ResultRow key={row.key} row={row} onResultRevealClick={onResultRevealClick} />
            ))}
          </ul>
        </div>
      ))}
      {results.hasPreliminary && (
        <p className="text-sm text-muted-foreground">
          Preliminary results are not final yet. Placements can still change.
        </p>
      )}
      <Link
        to={`/at-show/${results.showId}`}
        className="inline-flex min-h-[44px] items-center text-sm font-medium text-primary underline-offset-4 hover:underline"
      >
        All results for this show in Ringside
      </Link>
    </div>
  );
}
