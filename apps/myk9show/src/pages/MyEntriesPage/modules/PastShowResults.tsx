/**
 * An opened past show row on My Shows (MYK9-3433 step 6): each dog's result in every class it
 * ran, with its Official or Preliminary tag, or "Not posted yet", and the classes it did not run
 * in their own words. A result the exhibitor has not opened keeps its "New result" reveal, so
 * the row never spoils it; an opened one keeps its "Result card". Refund notes stay beside them.
 *
 * @module MyEntriesPage/modules/PastShowResults
 */

import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import type { ResultCardModel } from '@/features/result-card';
import { OwnResultText } from './OwnResultText';
import { refundNoteText } from './refundNoteText';
import type { ShowResultRow, ShowResults } from './showResults';
import type { RefundNote } from './showMoneyState';

interface PastShowResultsProps {
  results: ShowResults;
  onResultRevealClick: (model: ResultCardModel) => void;
  /** dogId -> the refund recorded against that dog's order: a money fact stays on the row. */
  refunds: Readonly<Record<string, RefundNote>>;
  /** class row id -> the refund for that withdrawn or pulled class, printed under it. */
  classRefunds: Readonly<Record<string, RefundNote>>;
}

function ResultRow({
  row,
  onResultRevealClick,
  refund,
}: {
  row: ShowResultRow;
  onResultRevealClick: (model: ResultCardModel) => void;
  refund: RefundNote | undefined;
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
        {refund && <p className="text-sm text-muted-foreground">{refundNoteText(refund)}</p>}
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
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <OwnResultText text={state.text} official={state.official} />
          {row.faults != null && (
            <span className="text-sm text-muted-foreground">
              {row.faults} {row.faults === 1 ? 'fault' : 'faults'}
            </span>
          )}
          {/* An opened result keeps its card, as the class row's own "Result card" did. */}
          {state.model && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => state.model && onResultRevealClick(state.model)}
              className="min-h-[44px] shrink-0 border-border text-muted-foreground"
              aria-label={`Result card: ${row.className}`}
            >
              Result card
            </Button>
          )}
        </div>
      ) : state.kind === 'not-run' ? (
        <p className="text-sm text-muted-foreground first-letter:uppercase">{state.text}</p>
      ) : (
        <p className="text-sm text-muted-foreground">Not posted yet</p>
      )}
    </li>
  );
}

export function PastShowResults({
  results,
  onResultRevealClick,
  refunds,
  classRefunds,
}: PastShowResultsProps) {
  return (
    <div data-testid="past-show-results" className="space-y-3">
      {results.dogs.map(dog => (
        <div key={dog.dogId || dog.dogName} data-testid="past-results-dog">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h4 className="font-semibold text-foreground">{dog.dogName}</h4>
            <DogRecordLink dogId={dog.dogId} dogName={dog.dogName} />
          </div>
          {refunds[dog.dogId] && (
            <p className="text-sm text-muted-foreground">{refundNoteText(refunds[dog.dogId]!)}</p>
          )}
          <ul className="divide-y divide-border">
            {dog.rows.map(row => (
              <ResultRow
                key={row.key}
                row={row}
                onResultRevealClick={onResultRevealClick}
                refund={classRefunds[row.key]}
              />
            ))}
          </ul>
        </div>
      ))}
      {results.hasPreliminary && (
        <p className="text-sm text-muted-foreground">
          Preliminary results are not final yet. Placements can still change.
        </p>
      )}
      <RingsideResultsLink showId={results.showId} />
    </div>
  );
}

const LINK_CLASS =
  'inline-flex min-h-[44px] items-center text-sm font-medium text-primary underline-offset-4 hover:underline';

function DogRecordLink({ dogId, dogName }: { dogId: string; dogName: string }) {
  if (!dogId) return null;
  return (
    <Link to={`/dogs/${dogId}`} className={LINK_CLASS}>
      {dogName}&rsquo;s record
    </Link>
  );
}

function RingsideResultsLink({ showId }: { showId: string }) {
  return (
    <Link to={`/at-show/${showId}`} className={LINK_CLASS}>
      All results for this show in Ringside
    </Link>
  );
}

/**
 * A past show's result links under the full dog cards a show manager keeps (their class tools
 * stay): each dog's record and the show's results in Ringside, as the results view offers.
 */
export function PastShowLinks({
  showId,
  dogs,
}: {
  showId: string | null | undefined;
  dogs: readonly { dogId: string; dogName: string }[];
}) {
  return (
    <div data-testid="past-show-links" className="flex flex-wrap gap-x-4">
      {dogs.map(dog => (
        <DogRecordLink key={dog.dogId} dogId={dog.dogId} dogName={dog.dogName} />
      ))}
      {showId && <RingsideResultsLink showId={showId} />}
    </div>
  );
}
