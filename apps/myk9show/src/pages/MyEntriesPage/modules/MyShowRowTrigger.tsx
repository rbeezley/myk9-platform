/**
 * The always-visible head of a collapsed upcoming show row (MYK9-3433 Version D): the calendar
 * date block, the show name, then the dates, place and dogs on one wrapping line, and a chevron.
 * The facts are spaced apart with no separator glyph, like the header meta line (MYK9-2325), so
 * no wrapped line starts or ends on a dot.
 *
 * The whole head is the one button that opens the row in place; the heading wraps it, so the
 * show stays a level-three heading in the page outline. The countdown is the header's own
 * ("In 5 days"), carried over rather than dropped.
 *
 * @module MyEntriesPage/modules/MyShowRowTrigger
 */

import { ChevronDown } from 'lucide-react';
import { PracticeShowBadge } from '@/components/shows/PracticeShow';
import { CollapsibleTrigger } from '@/components/ui/collapsible';
import { useShowStore } from '@/store/showStore';
import type { MyShowGroup } from './groupEntriesByShow';
import { formatDogNameList } from './myShowHeaderFormat';
import { ShowDateBlock } from './ShowDateBlock';

export interface MyShowRowTriggerProps {
  /** The show: a group of entries, or a show the exhibitor only waits for (MYK9-3433 step 5). */
  group: Pick<MyShowGroup, 'showId' | 'showName' | 'showDate' | 'showEndDate'> & {
    dogs: ReadonlyArray<{ dogName: string }>;
  };
  /** The id of the show name, which names the row's section and its button. */
  nameId: string;
  /** "In 5 days", or null when there is no countdown to show. */
  countdown: string | null;
  /** The header's date line ("Sat–Sun, Feb 6–7"), already formatted. */
  dateRange: string;
  /** "City, ST", or '' when the show has none. */
  placeLabel: string;
  /** Last facts, such as "On a waitlist" for a show where a dog waits for a place. */
  notes?: readonly string[] | undefined;
}

export function MyShowRowTrigger({
  group,
  nameId,
  countdown,
  dateRange,
  placeLabel,
  notes = [],
}: MyShowRowTriggerProps) {
  const dogNames = formatDogNameList(group.dogs.map(dog => dog.dogName));
  // My Shows rows come from entries, so the show itself says whether it is a practice one.
  const isPractice = useShowStore(s => s.shows.find(show => show.id === group.showId)?.isPractice);
  const facts = [countdown ?? '', dateRange, placeLabel, dogNames, ...notes].filter(
    fact => fact.length > 0
  );
  return (
    // Base UI marks an open trigger with data-panel-open, not the data-open the shared trigger's
    // chevron rule reads, so the row turns its own chevron.
    // The button is named by the show name alone and described by the facts line, so the heading
    // and the section both read as the show's name.
    <h3 className="m-0">
      <CollapsibleTrigger
        data-testid="my-show-row-trigger"
        aria-labelledby={nameId}
        aria-describedby={facts.length > 0 ? `${nameId}-facts` : undefined}
        className="min-h-[44px] items-start gap-3 [&[data-panel-open]>svg]:rotate-180 rounded-lg py-3 text-left hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
      >
        <ShowDateBlock start={group.showDate} end={group.showEndDate} />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span
            id={nameId}
            className="myk9-entries-show-title myk9-entries-show-title--row [overflow-wrap:anywhere]"
          >
            {group.showName}
          </span>
          {isPractice && (
            <span className="self-start font-normal">
              <PracticeShowBadge show={{ isPractice }} />
            </span>
          )}
          {facts.length > 0 && (
            <span
              id={`${nameId}-facts`}
              className="myk9-entries-show-meta font-normal [overflow-wrap:anywhere]"
            >
              {facts.map((fact, index) => (
                <span key={fact}>
                  {fact}
                  {/* Heard, not seen: keeps the spoken description from running facts together. */}
                  {index < facts.length - 1 && <span className="sr-only">, </span>}
                </span>
              ))}
            </span>
          )}
        </span>
        <ChevronDown
          className="h-5 w-5 shrink-0 self-center text-muted-foreground transition-transform"
          aria-hidden="true"
        />
      </CollapsibleTrigger>
    </h3>
  );
}
