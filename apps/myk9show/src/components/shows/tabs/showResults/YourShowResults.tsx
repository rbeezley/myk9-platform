/**
 * The exhibitor's own released results at the top of the show's Results tab (MYK9-3365). The rows
 * come from `useShowEntriesForUser`, so release and privacy rules are the day view's, not new ones.
 *
 * @module components/shows/tabs/showResults/YourShowResults
 */

import { useMemo, useState } from 'react';
import { Chip } from '@/components/base/Chip';
import { Button } from '@/components/ui/button';
import { LoadingSkeleton } from '@/components/common/LoadingSkeleton';
import { useShowEntriesForUser, type EnrichedShowEntry } from '@/hooks/useShowEntriesForUser';
import { useMyShowResultsRead } from '@/features/at-show/useMyShowResults';
import { formatOrdinal } from '@/features/result-card/resultCardModel';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { useOnlineStatus } from '@/lib/networkUtils';
import type {
  SubmittedEntryDbRow,
  SubmittedEntryReadState,
} from '@/features/exhibitor-entry/submittedEntryProjection';
import { DogPortrait } from '../showEntries/DogPortrait';
import { ResultChip } from '../ResultChip';

interface YourShowResultsProps {
  showId: string;
  canonicalEntries?: readonly SubmittedEntryDbRow[] | undefined;
  entryDataState?: SubmittedEntryReadState;
}

function isReleased(entry: EnrichedShowEntry): boolean {
  return !!entry.result?.isReleased;
}

/**
 * Released, or known to have run and waiting. A past date alone is not a run: a missed or
 * never-accepted entry would wait for ever.
 */
function hasRun(entry: EnrichedShowEntry): boolean {
  if (entry.checkInStatus === 'pulled') return false;
  return isReleased(entry) || entry.queue?.kind === 'done';
}

function placementOf(entry: EnrichedShowEntry): number | null {
  const placement = entry.result?.qualified ? entry.result.placement : undefined;
  return placement && placement > 0 ? placement : null;
}

export function YourShowResults({
  showId,
  canonicalEntries,
  entryDataState = 'ready',
}: YourShowResultsProps) {
  const { scheduleEntries, isLoading, isError } = useShowEntriesForUser(
    showId,
    canonicalEntries ? { rows: canonicalEntries, state: entryDataState } : undefined
  );
  const read = useMyShowResultsRead(showId);
  const isOnline = useOnlineStatus();
  const { dogs } = useDogStoreCompat();
  const photoByDogId = useMemo(() => new Map(dogs.map(dog => [dog.id, dog.imageUrl])), [dogs]);
  const [dogId, setDogId] = useState<string | null>(null);

  if (isLoading || read.isLoading) return <LoadingSkeleton variant="cards" count={2} />;
  if (isError) {
    return (
      <p role="alert" className="text-sm text-muted-foreground">
        Your entries could not be loaded, so your results can't be shown.
      </p>
    );
  }

  const isConfirmed = isOnline && read.isConfirmed;
  // Unconfirmed, a missing result says nothing about release, so only the ones in hand show.
  const runs = scheduleEntries.filter(entry => (isConfirmed ? hasRun(entry) : isReleased(entry)));
  // Nothing of theirs can ever run (all withdrawn, say), so there is nothing to wait for.
  if (isConfirmed && scheduleEntries.length === 0) return null;
  const dogNames = new Map(runs.map(entry => [entry.dogId, entry.dogName]));
  const selected = dogId && dogNames.has(dogId) ? dogId : null;
  const shown = selected ? runs.filter(entry => entry.dogId === selected) : runs;
  const released = shown.filter(isReleased);

  return (
    <div className="space-y-6">
      <section aria-labelledby="your-results-heading" className="space-y-3">
        <h2 id="your-results-heading" className="text-lg font-semibold text-foreground">
          Your results
        </h2>
        {!isConfirmed && (
          <p role="status" className="text-sm text-muted-foreground">
            {isOnline
              ? "Your results couldn't be checked just now. Some may be missing."
              : "You're offline, so your results can't be checked. Reconnect to see what's released."}
          </p>
        )}
        {dogNames.size > 1 && (
          <div role="group" aria-label="Show results for" className="flex flex-wrap gap-2">
            {[[null, 'All dogs'] as const, ...dogNames].map(([id, name]) => (
              <Button
                key={id ?? 'all'}
                size="touch"
                variant={selected === id ? 'default' : 'outline'}
                aria-pressed={selected === id}
                onClick={() => setDogId(id)}
              >
                {name}
              </Button>
            ))}
          </div>
        )}
        {released.length > 0 && (
          <p className="text-sm text-muted-foreground">
            {released.filter(entry => entry.result?.qualified).length} qualified · {released.length}{' '}
            posted · {released.filter(entry => placementOf(entry)).length} placed
          </p>
        )}
        {shown.length === 0 && isConfirmed ? (
          <p className="text-sm text-muted-foreground">
            No results for your dogs yet. They show here once the show releases them.
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {shown.map(entry => {
              const placement = isReleased(entry) ? placementOf(entry) : null;
              return (
                <li
                  key={entry.entryId}
                  className="flex items-center gap-3 rounded-lg border bg-card p-4 shadow-sm"
                >
                  <DogPortrait
                    compact
                    name={entry.dogName}
                    imageUrl={photoByDogId.get(entry.dogId)}
                  />
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold text-foreground">{entry.dogName}</h3>
                    <p className="text-sm text-foreground">{entry.classTitle}</p>
                    <p className="text-xs text-muted-foreground">
                      {[entry.dayLabel, entry.trialName].filter(Boolean).join(' · ')}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {isReleased(entry) ? (
                        <ResultChip entry={entry} didNotRun={false} />
                      ) : (
                        <Chip color="stone" size="sm">
                          Results not released yet
                        </Chip>
                      )}
                      {placement && (
                        <Chip color={placement === 1 ? 'amber' : 'stone'} size="sm">
                          {formatOrdinal(placement)} place
                        </Chip>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <h2 className="text-lg font-semibold text-foreground">Whole show</h2>
    </div>
  );
}
