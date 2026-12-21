/**
 * "Results" on My Shows (MYK9-3294 phase 6): each dog's result in every class of the show that
 * just ended, for a few days after it. It sits below "Needs your attention", because a deadline
 * can still be acted on and a result cannot. A result the exhibitor has not opened yet keeps its
 * "New result" reveal here too, so this section never spoils it.
 *
 * @module MyEntriesPage/modules/RecentResultsSection
 */

import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import type { ResultCardModel } from '@/features/result-card';
import type { RecentResultRow, RecentResultsModel } from './recentResults';

interface RecentResultsSectionProps {
  model: RecentResultsModel | null;
  onResultRevealClick: (model: ResultCardModel) => void;
}

function ResultRow({
  row,
  onResultRevealClick,
}: {
  row: RecentResultRow;
  onResultRevealClick: (model: ResultCardModel) => void;
}) {
  const { state } = row;
  return (
    <li
      data-testid="recent-result-row"
      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2"
    >
      <div className="min-w-0">
        <p className="font-medium text-foreground">{row.className}</p>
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
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium tabular-nums text-foreground">{state.text}</span>
          <span
            className={
              state.official
                ? 'rounded border border-border px-1.5 py-0.5 text-muted-foreground'
                : 'rounded border border-warning/40 bg-warning/10 px-1.5 py-0.5 text-foreground'
            }
          >
            {state.official ? 'Official' : 'Preliminary'}
          </span>
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">Not posted yet</p>
      )}
    </li>
  );
}

export function RecentResultsSection({ model, onResultRevealClick }: RecentResultsSectionProps) {
  if (!model) return null;
  return (
    <section
      aria-labelledby="recent-results-heading"
      data-testid="recent-results"
      className="space-y-3"
    >
      <div>
        <h2 id="recent-results-heading" className="text-lg font-semibold text-foreground">
          Results
        </h2>
        <p className="text-sm text-muted-foreground">
          {model.showName}
          {model.dateRange ? ` · ${model.dateRange}` : ''}
        </p>
      </div>
      <div className="space-y-3 rounded-lg border border-border bg-card p-4">
        {model.dogs.map(dog => (
          <div key={dog.dogId || dog.dogName} data-testid="recent-results-dog">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <h3 className="font-semibold text-foreground">{dog.dogName}</h3>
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
        {model.hasPreliminary && (
          <p className="text-sm text-muted-foreground">
            Preliminary results are not final yet. Placements can still change.
          </p>
        )}
        <Link
          to={`/at-show/${model.showId}`}
          className="inline-flex min-h-[44px] items-center text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          All results for this show in Ringside
        </Link>
      </div>
    </section>
  );
}
