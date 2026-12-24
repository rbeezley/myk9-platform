/**
 * Today's finished classes (MYK9-3433 step 2b): each dog's run once it is done, with its result.
 * A released result the exhibitor has not opened keeps its "New result" reveal, through the same
 * rule as past show results and the class rows (`classResultState`), so Today never spoils it.
 *
 * @module MyEntriesPage/modules/TodayFinishedList
 */

import { Button } from '@/components/ui/button';
import type { ResultCardModel } from '@/features/result-card';
import { OwnResultText } from './OwnResultText';
import { classResultState } from './showResults';
import type { TodayShow } from './myShowsToday';

export function TodayFinishedList({
  shows,
  multi,
  seenResultReleaseKeys,
  onResultRevealClick,
}: {
  shows: readonly TodayShow[];
  multi: boolean;
  seenResultReleaseKeys: ReadonlySet<string>;
  onResultRevealClick: (model: ResultCardModel) => void;
}) {
  const rows = shows.flatMap(show => show.finished.map(run => ({ run, show })));
  if (rows.length === 0) return null;
  return (
    <div>
      <h3 className="text-sm font-semibold text-foreground">Finished today</h3>
      <ul className="mt-1 divide-y divide-border">
        {rows.map(({ run, show }) => {
          const state = classResultState(
            run.cls,
            run.order,
            run.dogId,
            seenResultReleaseKeys,
            true
          );
          const name = `${run.dogName}, ${run.className}`;
          return (
            <li
              key={run.key}
              className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2"
            >
              <div className="min-w-0">
                <p className="break-words font-medium text-foreground">{name}</p>
                {multi && (
                  <p className="break-words text-sm text-muted-foreground">{show.showName}</p>
                )}
              </div>
              {state.kind === 'unseen' ? (
                <Button
                  type="button"
                  size="touch"
                  variant="outline"
                  onClick={() => onResultRevealClick(state.model)}
                  className="shrink-0 border-primary text-primary"
                  aria-label={`New result: ${name}`}
                >
                  New result
                </Button>
              ) : state.kind === 'result' ? (
                <OwnResultText text={state.text} official={state.official} />
              ) : (
                <p className="text-sm font-medium text-foreground">Run complete</p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
